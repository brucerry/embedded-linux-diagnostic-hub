import SerialResults from './capture/StoredSerialResults';
import ConsoleResults from './capture/StoredConsoleResults';
import type { ConsoleResultsAdmission } from './capture/use-console-results';
import { openCaptureRepository } from './capture/repository';
import { serialCaptureBackend } from './capture/serial-backend';
import { sshCaptureBackend } from './capture/ssh-backend';
import { sshConsoleBackend } from './capture/console-backend';
import { IndexedDbConsoleJournal } from './capture/indexeddb-console';
import type { SshExecutionMode, ConsoleCompletion } from '../../../shared/ssh-console';
import { outcomeOf } from '../../../shared/automation-result';
import { memo, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { BrushCleaning, Play } from 'lucide-react';
import {
    AUTOMATION_LIMITS,
    armPlan,
    calibratedNow,
    bytesBase64,
    serialPayload,
    validatePlan,
    type AutomationPlan,
    type AutomationRecord,
    type AutomationTransport,
    type ClockCalibration,
    type CommandStep,
} from '../../../shared/automation';
import { resolveWallTime, wallTimeOptions } from '../../../shared/automation-time';
import type { DesktopBridge } from '../../../shared/types';
import type { DeviceClockResponse } from '../../../shared/diagnostics/device-clock';
import { SerialSession } from '../serial/session';
import { FlowRunner, ResultStore, type FlowBackend, type FlowState } from './runner';
import { ActivityReleaseQueue } from './activity-release';
import { downloadResults, exportResults, type ExportFormat } from './exports';
import { draftIssues, type FieldIssue } from './draft-validation';
import { formatReceivedOutput } from './received-output';
import { observedDeviceTime } from './serial-completion';
import FlowViewerEntry from './flow/FlowViewerEntry';
import {
    prepareInspection,
    inspectionState,
    inspectionRecord,
    type FlowInspection,
} from './flow/inspection';
interface Props {
    clockAdmission: { quiesce(): Promise<() => void> };
    visible: boolean;
    serial: SerialSession;
    transport:
        | (Partial<AutomationTransport> & {
              readDeviceClock?(connection?: string): Promise<DeviceClockResponse>;
          })
        | null;
    connected: boolean;
    busy: boolean;
    blocked: boolean;
    target: { endpoint: string; username?: string } | null;
    onBusy(value: boolean): void;
    onConnect(): void;
    onSerial(): void;
}
interface ManualClockSample {
    valid: boolean;
    active: Props['transport'];
    connection: string | undefined;
    endpoint: string | undefined;
    username: string | undefined;
    connected: boolean;
}
const StoredSerialResults = memo(SerialResults);
const StoredConsoleResults = memo(ConsoleResults);
const GUIDE_STEPS = ['Connection', 'Commands', 'Timing', 'Review & Run'];
const step = (): CommandStep => ({
    id: crypto.randomUUID(),
    name: '',
    enabled: true,
    command: '',
    delaySeconds: 0,
});
function RequiredMark() {
    return (
        <span className="automation-required" aria-hidden="true">
            {' '}
            *
        </span>
    );
}
interface SetupStageFieldsProps {
    as: 'ol' | 'div';
    className: string;
    heading?: string;
    hidden: boolean;
    steps: CommandStep[];
    children: (step: CommandStep, index: number) => ReactNode;
}
// Preserve the mounted input controls while their stage is hidden. Opening the
// stage renders the latest draft and validation before moving focus.
const SetupStageFields = memo(
    function SetupStageFields({
        as: Container,
        className,
        heading,
        steps,
        children,
    }: SetupStageFieldsProps) {
        return (
            <Container className={className}>
                {heading && <h4>{heading}</h4>}
                {steps.map(children)}
            </Container>
        );
    },
    (previous, next) => previous.hidden && next.hidden,
);
// Keep the controls mounted during execution. Progress notifications need not
// rebuild a hidden panel. Visiting it or ending the run refreshes its children
// in the same render, before the existing validation and focus effects.
const SetupPanel = memo(
    function SetupPanel({ children }: { defer: boolean; children(): ReactNode }) {
        return children();
    },
    (previous, next) => previous.defer && next.defer,
);

export default function AutomationPage(props: Props) {
    const validationId = useId(),
        pageRef = useRef<HTMLElement>(null);
    const [touched, setTouched] = useState(new Set<string>()),
        [attempted, setAttempted] = useState(new Set<number>()),
        [pendingFocus, setPendingFocus] = useState<string | null>(null);
    const [guideStep, setGuideStep] = useState(0);
    const [headerOffset, setHeaderOffset] = useState(84);
    useEffect(() => {
        const header = document.querySelector('.site-header');
        if (!header) return;
        const measure = () => setHeaderOffset(header.getBoundingClientRect().height + 12);
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        measure();
        return () => observer.disconnect();
    }, []);
    const guideHeading = useRef<HTMLHeadingElement>(null),
        resultsHeading = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (props.visible) {
            guideHeading.current?.focus({ preventScroll: true });
            guideHeading.current?.scrollIntoView({ block: 'nearest' });
        }
    }, [guideStep]);
    const [steps, setSteps] = useState<CommandStep[]>(() => [step()]),
        [transport, setTransport] = useState<'ssh' | 'serial'>('ssh');
    const [sshMode, setSshMode] = useState<SshExecutionMode>('independent-script'),
        [consolePrompts, setConsolePrompts] = useState('');
    const cleanupActivity = useRef<string | undefined>(undefined);
    const cleanupActivityRetirement = useRef<(() => Promise<void>) | undefined>(undefined);
    const activityRetirements = useRef<ActivityReleaseQueue | null>(null);
    const [activityFailure, setActivityFailure] = useState('');
    const cleanupClock = useRef<(() => void) | undefined>(undefined);
    const manualClockSample = useRef<ManualClockSample | null>(null);
    const pendingClockSamples = useRef(0);
    const [timeout, setTimeoutValue] = useState('60'),
        [repeat, setRepeat] = useState(false),
        [repeatSeconds, setRepeatSeconds] = useState('10'),
        [scheduled, setScheduled] = useState(false),
        [date, setDate] = useState(''),
        [zone, setZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
        [offset, setOffset] = useState(''),
        [clockKind, setClockKind] = useState<'local' | 'device'>('local');
    const [referenceTick, setReferenceTick] = useState(Date.now());
    const [reorderNotice, setReorderNotice] = useState('');
    const [draggedId, setDraggedId] = useState<string | null>(null);
    const dragOriginal = useRef<CommandStep[] | null>(null);
    const dragTarget = useRef<string | null>(null);
    const dragScroll = useRef({ y: 0, timer: 0 as ReturnType<typeof setInterval> | 0 });
    const dragged = useRef<string | null>(null),
        activityEpoch = useRef(0),
        arming = useRef(false),
        armAttempt = useRef<symbol | null>(null);
    const zones = useMemo(
        () => [...new Set(['UTC', zone, ...Intl.supportedValuesOf('timeZone')])].sort(),
        [],
    );
    const zoneOptions = useMemo(
        () =>
            zones.map((z) => (
                <option key={z} value={z}>
                    {z}
                </option>
            )),
        [zones],
    );
    const scheduleOptions = useMemo(() => {
        try {
            return { matches: wallTimeOptions(date, zone), error: '' };
        } catch (e) {
            return { matches: [], error: e instanceof Error ? e.message : String(e) };
        }
    }, [date, zone]);
    useEffect(() => {
        const timer = window.setInterval(() => setReferenceTick(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);
    const [captureClock, setCaptureClock] = useState(false),
        [delayDraft, setDelayDraft] = useState<Record<string, string>>({});
    const [ending, setEnding] = useState<AutomationPlan['serial']['lineEnding']>('CR'),
        [prompt, setPrompt] = useState(''),
        [prefix, setPrefix] = useState('');
    const [calibration, setCalibration] = useState<ClockCalibration>(),
        [sampling, setSampling] = useState(false),
        [state, setState] = useState<FlowState>({
            state: 'idle',
            message: 'Ready to build.',
        }),
        [error, setError] = useState(''),
        [running, setRunning] = useState(false);
    const captureOwners = useRef(new Set<string>());
    const [flowInspection, setFlowInspection] = useState<FlowInspection | null>(null);
    const flowInspectionId = useRef<string | null>(null);
    const [catalogRevision, setCatalogRevision] = useState(0),
        [captureActionBusy, setCaptureActionBusy] = useState(false);
    const consoleResultsAdmission = useRef<ConsoleResultsAdmission | null>(null),
        cleanupConsoleResults = useRef<(() => void) | undefined>(undefined);
    const [serialStatus, setSerialStatus] = useState(props.serial.current),
        [rows, setRows] = useState<AutomationRecord[]>([]),
        [selected, setSelected] = useState(new Set<string>()),
        [search, setSearch] = useState(''),
        [status, setStatus] = useState('all'),
        [commandFilter, setCommandFilter] = useState('all'),
        [displayClock, setDisplayClock] = useState('local'),
        [format, setFormat] = useState<ExportFormat>('json'),
        [scope, setScope] = useState('filtered'),
        [newRows, setNewRows] = useState(0);
    const store = useRef(new ResultStore()),
        viewport = useRef<HTMLDivElement>(null),
        follow = useRef(true),
        latest = useRef(props),
        runner = useRef<FlowRunner | null>(null);
    latest.current = props;
    if (!activityRetirements.current)
        activityRetirements.current = new ActivityReleaseQueue((message) => {
            setActivityFailure(message);
            const active =
                arming.current ||
                Boolean(runner.current?.busy) ||
                Boolean(activityRetirements.current?.hasFailures);
            setRunning(active);
            latest.current.onBusy(active);
        });
    if (!runner.current)
        runner.current = new FlowRunner(
            (next) => {
                const inspected = flowInspectionId.current;
                setState(next);
                setFlowInspection((current) => inspectionState(current, inspected, next));
                const active =
                    Boolean(next.cleanupPending) ||
                    ['waiting', 'running', 'delaying'].includes(next.state) ||
                    Boolean(activityRetirements.current?.hasFailures);
                setRunning(active);
                latest.current.onBusy(active);
            },
            async (r) => {
                const inspected = flowInspectionId.current;
                if (r.consoleCapture) {
                    setCatalogRevision((value) => value + 1);
                    setFlowInspection((current) => inspectionRecord(current, inspected, r));
                    return;
                }
                if (!r.stored) {
                    const reason =
                        r.stderr || 'Capture storage was unavailable before the command.';
                    setError(reason);
                    throw Error(reason);
                }
                try {
                    const repository = await openCaptureRepository();
                    if (!repository.record)
                        throw Error('Stored command outcome support is unavailable.');
                    await repository.record(r.stored.id, outcomeOf(r));
                } catch (error) {
                    setError(
                        'Raw capture retained; execution metadata could not be saved: ' +
                            (error instanceof Error ? error.message : String(error)),
                    );
                    setCatalogRevision((value) => value + 1);
                    throw error;
                }
                setCatalogRevision((value) => value + 1);
                setFlowInspection((current) => inspectionRecord(current, inspected, r));
            },
        );
    useEffect(() => props.serial.subscribe(setSerialStatus), [props.serial]);
    useEffect(() => {
        const interrupt = (reason: string) => {
            activityEpoch.current++;
            runner.current?.interrupt(reason);
        };
        const exit = () => interrupt('Page exited. Arm explicitly to resume.');
        const unsubscribe = window.diagnosticHub?.onAutomationInterrupted?.(interrupt);
        window.addEventListener('pagehide', exit);
        return () => {
            unsubscribe?.();
            window.removeEventListener('pagehide', exit);
            exit();
        };
    }, []);
    useEffect(() => {
        if (props.blocked && runner.current?.busy) runner.current.cancel();
    }, [props.blocked]);
    useEffect(() => {
        const active = props.transport,
            connection = active?.automationConnection?.(),
            endpoint = props.target?.endpoint,
            username = props.target?.username,
            connected = props.connected;
        return () => {
            const attempt = manualClockSample.current;
            if (
                attempt &&
                attempt.active === active &&
                attempt.connection === connection &&
                attempt.endpoint === endpoint &&
                attempt.username === username &&
                attempt.connected === connected
            )
                attempt.valid = false;
        };
    }, [
        props.transport,
        props.connected,
        props.target?.endpoint,
        props.target?.username,
        props.transport?.automationConnection?.(),
    ]);
    const connected =
        transport === 'serial'
            ? serialStatus.state === 'connected'
            : props.connected &&
              Boolean(props.transport?.runAutomation && props.transport.automationConnection);
    const value = (s: string, field: string) => {
        if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(s))
            throw Error(field + ': enter a finite nonnegative number.');
        return Number(s);
    };
    const build = () => {
        let start: AutomationPlan['start'] = null;
        if (scheduled) {
            const resolved = resolveWallTime(date, zone, offset || undefined);
            start = {
                epochMs: resolved.epochMs,
                clock: clockKind,
                zone,
                wallTime: date,
                utcOffset: resolved.offset,
                ...(clockKind === 'device' ? { calibration } : {}),
            };
        }
        return validatePlan({
            captureDeviceTime: transport === 'ssh' && sshMode === 'console' ? false : captureClock,
            transport,
            ...(transport === 'ssh'
                ? {
                      ssh:
                          sshMode === 'console'
                              ? {
                                    mode: sshMode,
                                    ready: {
                                        role: 'shell-prompt' as const,
                                        literals: consolePrompts.split(/\r?\n/),
                                    },
                                    completion: {
                                        role: 'shell-prompt' as const,
                                        literals: consolePrompts.split(/\r?\n/),
                                    },
                                }
                              : { mode: sshMode },
                  }
                : {}),
            steps: steps.map(({ ssh, ...s }, i) => ({
                ...s,
                name: s.name.trim() || 'Step ' + (i + 1),
                ...(transport === 'ssh' && sshMode === 'console'
                    ? {
                          enterOnly: false,
                          ssh: {
                              intent: ssh?.intent ?? 'script',
                              ...(ssh?.completion ? { completion: ssh.completion } : {}),
                          },
                      }
                    : {}),
            })),
            timeoutSeconds: value(timeout, 'Timeout'),
            repeatSeconds: repeat ? value(repeatSeconds, 'Repetition') : null,
            start,
            serial:
                transport === 'serial'
                    ? { lineEnding: ending, prompt, timestampPrefix: prefix }
                    : { lineEnding: ending, prompt: '', timestampPrefix: '' },
        });
    };
    let plan: AutomationPlan | undefined,
        validation = '';
    try {
        plan = build();
        if (plan.start)
            armPlan(
                plan,
                Date.now(),
                performance.now(),
                transport === 'ssh'
                    ? (props.transport?.automationConnection?.() ?? '')
                    : String(props.serial.current.generation),
            );
    } catch (e) {
        validation = e instanceof Error ? e.message : String(e);
    }
    const fieldIssues = draftIssues({
        sshMode,
        consolePrompts,
        transport,
        steps,
        timeout,
        repeat,
        repeatSeconds,
        scheduled,
        date,
        zone,
        offset,
        clockKind,
        ending,
        prompt,
        prefix,
        calibration,
        // Pair current wall/elapsed observations; the display tick may be delayed.
        local: Date.now(),
        mono: performance.now(),
        connection:
            transport === 'ssh'
                ? (props.transport?.automationConnection?.() ?? '')
                : String(props.serial.current.generation),
    });
    const visibleIssue = (key: string) =>
        fieldIssues.find(
            (i) =>
                i.key === key &&
                (touched.has(key) ||
                    attempted.has(i.stage) ||
                    guideStep === 3 ||
                    (key === 'offset' &&
                        (touched.has('date') || touched.has('time') || touched.has('zone')))),
        );
    const fieldProps = (key: string, required = false) => ({
        'data-validation-field': key,
        style: { scrollMarginTop: headerOffset + 12, scrollMarginBottom: 80 },
        'aria-required': required || undefined,
        'aria-invalid': visibleIssue(key) ? true : undefined,
        'aria-describedby': validationId + '-' + key,
        onBlur: () => setTouched((previous) => new Set([...previous, key])),
    });
    const fieldError = (key: string) => (
        <small id={validationId + '-' + key} className="automation-field-error" aria-live="polite">
            {visibleIssue(key)?.message || ' '}
        </small>
    );
    const focusIssue = (issue: FieldIssue) => {
        setAttempted((previous) => new Set([...previous, issue.stage]));
        setGuideStep(issue.stage);
        setPendingFocus(issue.key);
    };
    useEffect(() => {
        if (!pendingFocus) return;
        const field = Array.from(
            pageRef.current?.querySelectorAll<HTMLElement>('[data-validation-field]') ?? [],
        ).find((el) => el.dataset.validationField === pendingFocus);
        if (field) {
            let ancestor = field.parentElement;
            while (ancestor) {
                if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
                ancestor = ancestor.parentElement;
            }
            field.focus({ preventScroll: true });
            field.scrollIntoView({ block: 'nearest' });
        }
        setPendingFocus(null);
    }, [pendingFocus, guideStep]);
    const goToStage = (index: number) => {
        if (index === 3) setAttempted(new Set([0, 1, 2]));
        setGuideStep(index);
    };
    const nextStage = () => {
        setAttempted((previous) => new Set([...previous, guideStep]));
        const invalid = fieldIssues.find((i) => i.stage === guideStep);
        if (invalid) focusIssue(invalid);
        else goToStage(Math.min(3, guideStep + 1));
    };
    const summaryIssue = fieldIssues.find((i) => visibleIssue(i.key));
    const sample = async (active = props.transport): Promise<ClockCalibration> => {
        if (transport !== 'ssh' || !active?.readDeviceClock || !active.automationConnection)
            throw Error(
                'Device clock: arbitrary Serial timestamp latency cannot establish a verified schedule. Use local time.',
            );
        const connection = active.automationConnection(),
            local = Date.now(),
            mono = performance.now(),
            response = await active.readDeviceClock(connection),
            elapsed = performance.now() - mono;
        if (
            response.status !== 'available' ||
            response.sample.epochSeconds === null ||
            response.sample.utcOffsetMinutes === null
        )
            throw Error('Device clock: target epoch/offset are unavailable.');
        if (connection !== active.automationConnection())
            throw Error('Device clock: connection changed.');
        if (elapsed > 2000 || Math.abs(Date.now() - local - elapsed) > 1000)
            throw Error('Device clock: sample uncertainty or clock drift is too large.');
        return {
            source: 'SSH fixed read-only clock sample (date)',
            connection,
            deviceEpochMs: response.sample.epochSeconds * 1000,
            sampledLocalMs: local + elapsed / 2,
            sampledMonoMs: mono + elapsed / 2,
            uncertaintyMs: 1000 + elapsed / 2,
            zone:
                (response.sample.zone ?? 'offset') +
                ' UTC' +
                response.sample.utcOffsetMinutes +
                ' minutes',
        };
    };
    const invalidateManualClockSample = () => {
        if (manualClockSample.current) manualClockSample.current.valid = false;
    };
    const changeTransport = (value: 'ssh' | 'serial') => {
        invalidateManualClockSample();
        setTransport(value);
        setCalibration(undefined);
    };
    const changeClockKind = (value: 'local' | 'device') => {
        invalidateManualClockSample();
        setClockKind(value);
    };
    const changeScheduled = (value: boolean) => {
        invalidateManualClockSample();
        setScheduled(value);
    };
    const sampleClicked = () => {
        const attempt: ManualClockSample = {
            valid: true,
            active: props.transport,
            connection: props.transport?.automationConnection?.(),
            endpoint: props.target?.endpoint,
            username: props.target?.username,
            connected: props.connected,
        };
        manualClockSample.current = attempt;
        const epoch = activityEpoch.current;
        const current = () =>
            manualClockSample.current === attempt &&
            attempt.valid &&
            activityEpoch.current === epoch &&
            latest.current.transport === attempt.active &&
            latest.current.connected &&
            latest.current.target?.endpoint === attempt.endpoint &&
            latest.current.target?.username === attempt.username &&
            attempt.active?.automationConnection?.() === attempt.connection;
        pendingClockSamples.current++;
        setSampling(true);
        setError('');
        void sample()
            .then((value) => {
                if (current()) setCalibration(value);
            })
            .catch((e) => {
                if (current()) setError(e.message);
            })
            .finally(() => {
                pendingClockSamples.current--;
                if (manualClockSample.current === attempt) manualClockSample.current = null;
                setSampling(pendingClockSamples.current > 0);
            });
    };
    const retireActivity = (
        held: string | undefined,
        desktop: Pick<DesktopBridge, 'releaseAutomationActivity'> | undefined,
        resume: (() => void) | undefined,
        resumeClock: (() => void) | undefined,
        transportRetired: boolean,
    ) => {
        let retire!: () => Promise<void>;
        const owned = activityRetirements.current!.create(
            async () => {
                if (!held) return;
                if (!desktop?.releaseAutomationActivity)
                    throw Error(
                        'Background activity release is unavailable. Keep this window open.',
                    );
                await desktop.releaseAutomationActivity(held);
            },
            [
                () => {
                    if (cleanupConsoleResults.current === resume)
                        cleanupConsoleResults.current = undefined;
                    resume?.();
                },
                () => {
                    if (cleanupClock.current === resumeClock) cleanupClock.current = undefined;
                    resumeClock?.();
                },
                () => {
                    if (cleanupActivityRetirement.current === retire)
                        cleanupActivityRetirement.current = undefined;
                },
            ],
            transportRetired,
        );
        retire = () => {
            // The attempt closure retains the ID and resumes even after this current-owner slot moves on.
            if (cleanupActivity.current === held) cleanupActivity.current = undefined;
            return owned();
        };
        return retire;
    };
    const cancel = () => {
        if (runner.current?.cleanupPending) {
            const retire = cleanupActivityRetirement.current;
            if (!retire) {
                setError('The owned cleanup continuation is unavailable. Keep this window open.');
                return;
            }
            void runner.current
                .retryCleanup()
                .then(retire)
                .catch((error) => {
                    if (!activityRetirements.current?.hasFailures)
                        setError(error instanceof Error ? error.message : String(error));
                });
            return;
        }
        if (!arming.current && !runner.current?.busy && activityRetirements.current?.hasFailures) {
            // Explicit retry joins the same retained IDs; it never repeats a command or starts a run.
            void activityRetirements.current.retryFailures().catch(() => {});
            return;
        }
        activityEpoch.current++;
        runner.current!.cancel();
        if (arming.current && !runner.current!.busy) {
            // A pending host lease cannot be cancelled, but its continuation can be fenced.
            // Its owner still releases any lease granted after this cancellation.
            armAttempt.current = null;
            arming.current = false;
            flowInspectionId.current = null;
            setFlowInspection(null);
            // Cancelling this arm cannot retire an older failed activity release.
            const active = Boolean(activityRetirements.current?.hasFailures);
            setRunning(active);
            latest.current.onBusy(active);
            setState({
                state: 'paused',
                message: 'Flow cancelled before arming. Arm explicitly to resume.',
            });
        }
    };
    const start = async (once = false) => {
        if (arming.current || runner.current?.busy || activityRetirements.current?.hasFailures)
            return;
        if (fieldIssues[0]) {
            focusIssue(fieldIssues[0]);
            return;
        }
        arming.current = true;
        const attempt = Symbol('automation arming');
        armAttempt.current = attempt;
        let inspectionId: string | undefined,
            flowStarted = false,
            hasFlowFinalizer = false;
        let lease: string | undefined;
        let resumeConsoleResults: (() => void) | undefined;
        let resumeClock: (() => void) | undefined;
        const desktop = window.diagnosticHub;
        const epoch = ++activityEpoch.current;
        setError('');
        try {
            const snapshot = build();
            if (once) {
                snapshot.repeatSeconds = null;
            }
            if (document.hidden || !connected || props.busy || props.blocked || captureActionBusy)
                throw Error('Wait for the selected transport and current collection.');
            const inspection = prepareInspection(snapshot);
            inspectionId = inspection.active.id;
            flowInspectionId.current = inspectionId;
            setFlowInspection(inspection);
            const active = props.transport,
                serial = props.serial,
                connection =
                    snapshot.transport === 'ssh'
                        ? active!.automationConnection!()
                        : String(serial.current.generation),
                target =
                    snapshot.transport === 'ssh'
                        ? { ...(props.target ?? { endpoint: 'SSH target' }) }
                        : { endpoint: serial.current.label, serialSettings: serial.framing };
            latest.current.onBusy(true);
            setRunning(true);
            resumeClock = await props.clockAdmission.quiesce();
            if (armAttempt.current !== attempt) return;
            const repository =
                snapshot.transport === 'ssh' && snapshot.ssh?.mode === 'console'
                    ? undefined
                    : await openCaptureRepository();
            if (armAttempt.current !== attempt) return;
            const backend: FlowBackend =
                snapshot.transport === 'serial'
                    ? serialCaptureBackend(serial, repository!)
                    : snapshot.ssh?.mode === 'console'
                      ? sshConsoleBackend(
                            active!,
                            window.diagnosticHub ? 'local-client' : 'gateway',
                            target,
                            () =>
                                !latest.current.blocked &&
                                latest.current.connected &&
                                latest.current.transport === active,
                            () => IndexedDbConsoleJournal.open(),
                            () => sample(active),
                            async () => {
                                if (!consoleResultsAdmission.current)
                                    throw Error(
                                        'Console results admission is unavailable. Arm explicitly to resume.',
                                    );
                                resumeConsoleResults =
                                    await consoleResultsAdmission.current.quiesce();
                            },
                            () => resumeConsoleResults?.(),
                        )
                      : sshCaptureBackend(
                            active!,
                            repository!,
                            window.diagnosticHub ? 'local-client' : 'gateway',
                            target,
                            () =>
                                !latest.current.blocked &&
                                latest.current.connected &&
                                latest.current.transport === active,
                            () => sample(active),
                        );
            latest.current.onBusy(true);
            setRunning(true);
            lease = await desktop?.acquireAutomationActivity?.();
            if (armAttempt.current !== attempt) return;
            if (
                activityEpoch.current !== epoch ||
                latest.current.blocked ||
                !backend.available() ||
                backend.connection() !== connection
            )
                throw Error(
                    'Automation eligibility changed while arming. Arm explicitly to resume.',
                );
            hasFlowFinalizer = Boolean(backend.finishFlow);
            const task = runner.current!.start(snapshot, backend);
            flowStarted = true;
            await task;
        } catch (e) {
            if (armAttempt.current === attempt)
                setError(e instanceof Error ? e.message : String(e));
        } finally {
            if (!flowStarted && inspectionId && flowInspectionId.current === inspectionId) {
                flowInspectionId.current = null;
                setFlowInspection(null);
            }
            // Each host-release attempt retains its own ID/resumes, independently of later arms.
            const pending = flowStarted && Boolean(runner.current?.cleanupPending);
            const retire = retireActivity(
                lease,
                desktop,
                resumeConsoleResults,
                resumeClock,
                flowStarted && hasFlowFinalizer,
            );
            if (pending) {
                cleanupActivity.current = lease;
                cleanupConsoleResults.current = resumeConsoleResults;
                cleanupClock.current = resumeClock;
                cleanupActivityRetirement.current = retire;
            } else await retire().catch(() => {});
            if (armAttempt.current === attempt) {
                armAttempt.current = null;
                arming.current = false;
                const active = pending || Boolean(activityRetirements.current?.hasFailures);
                setRunning(active);
                latest.current.onBusy(active);
            }
        }
    };
    const edit = (id: string, patch: Partial<CommandStep>) =>
        setSteps((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    const sendsEnter = (s: CommandStep) =>
        transport === 'serial'
            ? Boolean(s.enterOnly)
            : sshMode === 'console' && s.ssh?.intent === 'send-enter';
    const move = (index: number, delta: number) => {
        if (
            running ||
            arming.current ||
            props.blocked ||
            index + delta < 0 ||
            index + delta >= steps.length
        )
            return;
        setReorderNotice('Step moved to position ' + (index + delta + 1));
        setSteps((list) => {
            const next = [...list];
            [next[index], next[index + delta]] = [next[index + delta], next[index]];
            return next;
        });
    };
    const finishDrag = (commit: boolean) => {
        if (!dragged.current) return;
        if (!commit && dragOriginal.current) setSteps(dragOriginal.current);
        setReorderNotice(commit ? 'Step order updated.' : 'Reordering cancelled.');
        dragged.current = null;
        dragOriginal.current = null;
        dragTarget.current = null;
        setDraggedId(null);
        clearInterval(dragScroll.current.timer);
        dragScroll.current.timer = 0;
    };
    const previewDrag = (targetId: string) => {
        const sourceId = dragged.current;
        if (running || arming.current || props.blocked || !sourceId) return;
        if (sourceId === targetId) {
            dragTarget.current = null;
            return;
        }
        if (dragTarget.current === targetId) return;
        dragTarget.current = targetId;
        setSteps((list) => {
            const from = list.findIndex((s) => s.id === sourceId),
                to = list.findIndex((s) => s.id === targetId);
            if (from < 0 || to < 0) return list;
            const next = [...list];
            const [item] = next.splice(from, 1);
            next.splice(to, 0, item);
            return next;
        });
    };
    useEffect(() => {
        if (running || props.blocked || !props.visible) finishDrag(false);
    }, [running, props.blocked, props.visible]);
    useEffect(() => {
        const cancel = (event: KeyboardEvent) => {
            if (event.key === 'Escape') finishDrag(false);
        };
        const trackPointer = (event: DragEvent) => {
            if (dragged.current) dragScroll.current.y = event.clientY;
        };
        window.addEventListener('keydown', cancel);
        window.addEventListener('dragover', trackPointer, true);
        return () => {
            window.removeEventListener('keydown', cancel);
            window.removeEventListener('dragover', trackPointer, true);
            clearInterval(dragScroll.current.timer);
        };
    }, []);
    // Live progress can change many times between draft edits. Rebuild the
    // escaped commands only when the displayed input or its encoding changes.
    const commandPreview = useMemo(
        () =>
            steps
                .filter((s) => s.enabled)
                .map((s) => (
                    <div key={s.id}>
                        <strong>
                            {s.name || 'Step ' + (steps.indexOf(s) + 1)} · delay {s.delaySeconds}s
                        </strong>
                        <pre>
                            {JSON.stringify(
                                s.command +
                                    (transport === 'serial'
                                        ? {
                                              none: '',
                                              CR: '\r',
                                              LF: '\n',
                                              CRLF: '\r\n',
                                          }[ending]
                                        : sshMode === 'console'
                                          ? '\r'
                                          : ''),
                            )}
                        </pre>
                        {transport === 'ssh' && sshMode === 'console' && (
                            <small className="automation-note">
                                {s.ssh?.intent === 'send-enter' ? 'Send Enter' : 'Script + CR'} ·{' '}
                                {(s.ssh?.completion?.role ?? 'shell-prompt') === 'shell-prompt'
                                    ? 'Shell prompt'
                                    : 'Intermediate input prompt'}{' '}
                                ·{' '}
                                {JSON.stringify(
                                    s.ssh?.completion?.literals ?? consolePrompts.split(/\r?\n/),
                                )}
                            </small>
                        )}
                    </div>
                )),
        [steps, transport, ending, sshMode, consolePrompts],
    );
    // The ownership set, current runner and latest parent callback live in refs.
    // Keep the listeners stable between catalog updates, including during cleanup.
    const captureBusy = useMemo(() => {
        const listener = (owner: 'serial' | 'ssh' | 'console') => (value: boolean) => {
            if (value) captureOwners.current.add(owner);
            else captureOwners.current.delete(owner);
            setCaptureActionBusy(captureOwners.current.size > 0);
            latest.current.onBusy(
                captureOwners.current.size > 0 || Boolean(runner.current?.busy) || arming.current,
            );
        };
        return { serial: listener('serial'), ssh: listener('ssh'), console: listener('console') };
    }, []);
    let reference = 'Unavailable';
    try {
        const now =
            clockKind === 'device'
                ? calibratedNow(
                      calibration!,
                      referenceTick,
                      performance.now(),
                      props.transport?.automationConnection?.() ?? '',
                  )
                : referenceTick;
        reference = new Intl.DateTimeFormat(undefined, {
            timeZone: zone,
            dateStyle: 'medium',
            timeStyle: 'long',
            hourCycle: 'h23',
        }).format(now);
    } catch {
        reference =
            clockKind === 'device'
                ? 'Verified device time unavailable or stale. Sample again.'
                : 'Choose a valid timezone.';
    }
    const filtered = rows.filter(
        (r) =>
            (status === 'all' || r.completion === status) &&
            (commandFilter === 'all' || r.name === commandFilter) &&
            (!search ||
                (r.name + ' ' + r.command + ' ' + r.stdout + ' ' + r.stderr)
                    .toLowerCase()
                    .includes(search.toLowerCase())),
    );
    const chosen =
        scope === 'selected'
            ? rows.filter((r) => selected.has(r.id))
            : scope === 'all'
              ? rows
              : filtered;
    const exportClicked = () => {
        try {
            downloadResults(
                exportResults(
                    chosen,
                    format,
                    scope === 'all' ? 'all-retained' : scope,
                    store.current.evicted,
                ),
                format,
            );
            setError('');
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
    };
    return (
        <section
            ref={pageRef}
            className="automation-page"
            hidden={!props.visible}
            aria-label="Automation"
        >
            <div className="automation-intro automation-guide-heading">
                <h2>Ordered command flow</h2>
                {props.visible && (
                    <FlowViewerEntry
                        draft={{
                            transport,
                            steps,
                            timeoutSeconds: Number(timeout),
                            repeatSeconds: repeat ? Number(repeatSeconds) : null,
                            start: plan?.start ?? null,
                            serial: { lineEnding: ending, prompt, timestampPrefix: prefix },
                            ...(transport === 'ssh'
                                ? {
                                      ssh:
                                          sshMode === 'console'
                                              ? {
                                                    mode: sshMode,
                                                    ready: {
                                                        role: 'shell-prompt',
                                                        literals: consolePrompts.split(/\r?\n/),
                                                    },
                                                    completion: {
                                                        role: 'shell-prompt',
                                                        literals: consolePrompts.split(/\r?\n/),
                                                    },
                                                }
                                              : { mode: sshMode },
                                  }
                                : {}),
                        }}
                        draftTiming={
                            scheduled
                                ? date + ' · ' + zone + ' · ' + clockKind + ' clock (draft)'
                                : undefined
                        }
                        active={flowInspection?.active ?? null}
                        busy={running}
                        state={flowInspection?.state ?? state}
                        evidence={flowInspection?.evidence ?? []}
                    />
                )}
                <button
                    className="button secondary"
                    onClick={() => {
                        resultsHeading.current?.scrollIntoView({ block: 'start' });
                        resultsHeading.current?.focus({ preventScroll: true });
                    }}
                >
                    {transport === 'serial'
                        ? 'Stored Serial results'
                        : sshMode === 'console'
                          ? 'Stored SSH console results'
                          : 'Stored SSH results'}
                </button>
            </div>
            <nav className="automation-guide-nav" aria-label="Automation setup steps">
                {GUIDE_STEPS.map((name, index) => (
                    <button
                        key={name}
                        className={'automation-guide-tab ' + (guideStep === index ? 'active' : '')}
                        aria-current={guideStep === index ? 'step' : undefined}
                        onClick={() => goToStage(index)}
                        disabled={props.blocked}
                    >
                        <span>{index + 1}</span>
                        {name}
                    </button>
                ))}
            </nav>
            {(running || state.state !== 'idle') && (
                <div
                    className={'automation-live-controls ' + (running ? 'is-running' : '')}
                    style={{ top: running ? headerOffset : undefined }}
                >
                    <p className="automation-state" role="status">
                        {activityFailure
                            ? activityFailure + ' Previous flow: ' + state.message
                            : state.message}
                        {running ? ' · Armed snapshot frozen; edits apply next run' : ''}
                    </p>
                    {running && (
                        <div className="automation-run-actions">
                            {' '}
                            <button className="button danger" disabled={!running} onClick={cancel}>
                                {state.cleanupPending ||
                                (!arming.current && !runner.current?.busy && activityFailure)
                                    ? 'Retry cleanup'
                                    : 'Cancel run'}
                            </button>
                        </div>
                    )}
                </div>
            )}
            <div className="automation-guide-card">
                <h3
                    id="automation-guide-title"
                    style={{ scrollMarginTop: headerOffset }}
                    ref={guideHeading}
                    tabIndex={-1}
                >
                    {GUIDE_STEPS[guideStep]}
                </h3>
                <p className="automation-required-note">
                    Required fields are marked <span aria-hidden="true">*</span>.
                </p>
                <div
                    className="automation-stage"
                    hidden={guideStep !== 0}
                    role="group"
                    aria-label="Connection"
                >
                    <SetupPanel defer={running && guideStep !== 0}>
                        {() => (
                            <>
                                {' '}
                                <div className="automation-toolbar">
                                    {!connected && (
                                        <button
                                            className="button secondary"
                                            onClick={
                                                transport === 'ssh'
                                                    ? props.onConnect
                                                    : props.onSerial
                                            }
                                        >
                                            {transport === 'ssh'
                                                ? 'Connect SSH'
                                                : 'Serial controls'}
                                        </button>
                                    )}
                                    <label>
                                        Transport
                                        <select
                                            aria-label="Automation transport"
                                            value={transport}
                                            onChange={(e) =>
                                                changeTransport(e.target.value as 'ssh' | 'serial')
                                            }
                                        >
                                            <option value="ssh">SSH</option>
                                            <option value="serial">Serial</option>
                                        </select>
                                    </label>
                                    <span
                                        className="automation-session"
                                        id="automation-connection-state"
                                    >
                                        {connected
                                            ? 'Connected · ' +
                                              (transport === 'ssh'
                                                  ? props.target?.endpoint
                                                  : serialStatus.label)
                                            : 'Disconnected'}
                                    </span>
                                </div>
                                {transport === 'ssh' && (
                                    <div className="automation-fields">
                                        <label>
                                            SSH execution mode
                                            <select
                                                aria-label="SSH execution mode"
                                                value={sshMode}
                                                onChange={(event) =>
                                                    setSshMode(
                                                        event.target.value as SshExecutionMode,
                                                    )
                                                }
                                            >
                                                <option value="independent-script">
                                                    Independent script
                                                </option>
                                                <option value="console">Persistent console</option>
                                            </select>
                                        </label>
                                        {sshMode === 'console' && (
                                            <label>
                                                Shell prompt alternatives (one per line)
                                                <textarea
                                                    aria-label="SSH shell prompt alternatives"
                                                    {...fieldProps('console-prompts', true)}
                                                    rows={2}
                                                    value={consolePrompts}
                                                    spellCheck={false}
                                                    onChange={(event) =>
                                                        setConsolePrompts(event.target.value)
                                                    }
                                                />
                                                {fieldError('console-prompts')}
                                                <small className="automation-note">
                                                    Used for initial readiness and steps without an
                                                    override. Enter every expected prompt, including
                                                    changes after cd. Prompt observation does not
                                                    establish an exit code.
                                                </small>
                                            </label>
                                        )}
                                        {sshMode === 'console' &&
                                            !props.transport?.automationConsole && (
                                                <p role="status" className="automation-warning">
                                                    Update the desktop app or gateway to enable
                                                    persistent console capture.
                                                </p>
                                            )}
                                    </div>
                                )}
                                <div className="automation-fields automation-serial-fields">
                                    {' '}
                                    {transport === 'serial' && (
                                        <>
                                            <label>
                                                <span className="automation-field-label">
                                                    Append line ending{' '}
                                                    {steps.some((s) => s.enterOnly) && (
                                                        <RequiredMark />
                                                    )}
                                                </span>
                                                <select
                                                    aria-label="Serial automation line ending"
                                                    {...fieldProps(
                                                        'ending',
                                                        steps.some((s) => s.enterOnly),
                                                    )}
                                                    value={ending}
                                                    onChange={(e) =>
                                                        setEnding(e.target.value as typeof ending)
                                                    }
                                                >
                                                    {['none', 'CR', 'LF', 'CRLF'].map((x) => (
                                                        <option key={x}>{x}</option>
                                                    ))}
                                                </select>
                                                {fieldError('ending')}
                                            </label>
                                            <label>
                                                <span className="automation-field-label">
                                                    Completion prompt <RequiredMark />
                                                </span>
                                                <input
                                                    aria-label="Serial completion prompt"
                                                    {...fieldProps('prompt', true)}
                                                    value={prompt}
                                                    onChange={(e) => setPrompt(e.target.value)}
                                                />
                                                {fieldError('prompt')}
                                            </label>
                                            <details className="automation-more">
                                                <summary>
                                                    Advanced device timestamp extraction
                                                </summary>{' '}
                                                <label>
                                                    <span className="automation-field-label">
                                                        Optional device timestamp prefix
                                                    </span>
                                                    <input
                                                        aria-label="Serial timestamp prefix"
                                                        {...fieldProps('prefix', false)}
                                                        value={prefix}
                                                        onChange={(e) => setPrefix(e.target.value)}
                                                    />
                                                    {fieldError('prefix')}
                                                </label>
                                            </details>
                                            <small className="automation-note">
                                                Prompt match is not an exit code.
                                            </small>
                                        </>
                                    )}
                                </div>
                            </>
                        )}
                    </SetupPanel>
                </div>
                <div
                    className="automation-stage"
                    hidden={guideStep !== 1}
                    role="group"
                    aria-label="Commands"
                >
                    {' '}
                    <p className="automation-note">
                        Step names label results. Enter executable text in each command editor
                        below.
                    </p>
                    <p aria-live="polite" className="automation-reorder-notice">
                        {reorderNotice}
                    </p>
                    <SetupStageFields
                        as="ol"
                        className="automation-steps"
                        hidden={guideStep !== 1}
                        steps={steps}
                    >
                        {(s, i) => (
                            <li
                                key={s.id}
                                data-step-id={s.id}
                                draggable={!running && !props.blocked}
                                onPointerDownCapture={(e) => {
                                    const interactive = (e.target as Element).closest(
                                        'input, textarea, select, button, a, label, [contenteditable], [role="button"], [role="textbox"], [role="checkbox"], [role="slider"], [data-no-drag]',
                                    );
                                    e.currentTarget.draggable =
                                        !interactive && !running && !props.blocked;
                                }}
                                onDragStart={(e) => {
                                    if (
                                        running ||
                                        arming.current ||
                                        props.blocked ||
                                        !e.currentTarget.draggable
                                    ) {
                                        e.preventDefault();
                                        return;
                                    }
                                    dragged.current = s.id;
                                    dragOriginal.current = [...steps];
                                    setDraggedId(s.id);
                                    dragScroll.current.y = e.clientY;
                                    dragScroll.current.timer = setInterval(() => {
                                        const { y } = dragScroll.current;
                                        if (y < 72) window.scrollBy(0, -16);
                                        else if (y > innerHeight - 72) window.scrollBy(0, 16);
                                    }, 50);
                                    e.dataTransfer.effectAllowed = 'move';
                                    e.dataTransfer.setData('text/plain', s.id);
                                }}
                                onDragEnd={() => finishDrag(false)}
                                className={draggedId === s.id ? 'automation-drag-placeholder' : ''}
                                onDragOver={(e) => {
                                    if (!dragged.current || running || props.blocked) return;
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                    dragScroll.current.y = e.clientY;
                                    previewDrag(s.id);
                                }}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    finishDrag(true);
                                }}
                            >
                                <span
                                    className="automation-drag-handle"
                                    role="img"
                                    aria-label={
                                        'Drag step ' +
                                        (i + 1) +
                                        ' to reorder; use move buttons with keyboard'
                                    }
                                >
                                    ⠿
                                </span>
                                <div className="automation-step-heading">
                                    <strong>{i + 1}</strong>
                                    <label>
                                        <input
                                            type="checkbox"
                                            {...fieldProps(s.id + '.enabled')}
                                            checked={s.enabled}
                                            onChange={(e) =>
                                                edit(s.id, { enabled: e.target.checked })
                                            }
                                        />
                                        Enabled
                                    </label>
                                    <input
                                        aria-label={'Step ' + (i + 1) + ' name (optional)'}
                                        {...fieldProps(s.id + '.name')}
                                        placeholder="Step name (optional)"
                                        value={s.name}
                                        maxLength={120}
                                        onChange={(e) => edit(s.id, { name: e.target.value })}
                                    />
                                    <div className="automation-step-actions">
                                        <button
                                            className="button secondary"
                                            aria-label={'Move command ' + (i + 1) + ' up'}
                                            disabled={running || props.blocked || i === 0}
                                            onClick={() => move(i, -1)}
                                        >
                                            ↑
                                        </button>
                                        <button
                                            className="button"
                                            aria-label={'Move command ' + (i + 1) + ' down'}
                                            disabled={
                                                running || props.blocked || i === steps.length - 1
                                            }
                                            onClick={() => move(i, 1)}
                                        >
                                            ↓
                                        </button>
                                        <button
                                            className="button"
                                            disabled={steps.length >= 20}
                                            onClick={() =>
                                                setSteps((list) => {
                                                    const next = [...list];
                                                    next.splice(i + 1, 0, {
                                                        ...s,
                                                        id: crypto.randomUUID(),
                                                        name: s.name + ' copy',
                                                    });
                                                    return next;
                                                })
                                            }
                                        >
                                            Duplicate
                                        </button>
                                        <button
                                            className="button"
                                            disabled={steps.length === 1}
                                            onClick={() =>
                                                setSteps((list) =>
                                                    list.filter((x) => x.id !== s.id),
                                                )
                                            }
                                        >
                                            Remove
                                        </button>
                                    </div>
                                </div>
                                {fieldError(s.id + '.enabled')}
                                {fieldError(s.id + '.name')}
                                {transport === 'ssh' && sshMode === 'console' && (
                                    <label>
                                        SSH input
                                        <select
                                            aria-label={'Command ' + (i + 1) + ' SSH input'}
                                            value={s.ssh?.intent ?? 'script'}
                                            onChange={(event) =>
                                                edit(s.id, {
                                                    enterOnly: false,
                                                    ssh: {
                                                        ...s.ssh,
                                                        intent: event.target.value as
                                                            'script' | 'send-enter',
                                                    },
                                                    ...(event.target.value === 'send-enter'
                                                        ? { command: '' }
                                                        : {}),
                                                })
                                            }
                                        >
                                            <option value="script">Script (append CR)</option>
                                            <option value="send-enter">Send Enter (one CR)</option>
                                        </select>
                                    </label>
                                )}
                                <label className="automation-command-label">
                                    Command {i + 1} script{' '}
                                    {s.enabled && !sendsEnter(s) && <RequiredMark />}
                                    <textarea
                                        {...fieldProps(
                                            s.id + '.command',
                                            s.enabled && !sendsEnter(s),
                                        )}
                                        aria-label={'Command ' + (i + 1) + ' script'}
                                        value={s.command}
                                        rows={3}
                                        spellCheck={false}
                                        placeholder={
                                            transport === 'ssh'
                                                ? 'Type your script'
                                                : 'Type the console payload'
                                        }
                                        disabled={sendsEnter(s)}
                                        onChange={(e) =>
                                            edit(s.id, {
                                                command: e.target.value,
                                                enterOnly: false,
                                            })
                                        }
                                    />
                                    {fieldError(s.id + '.command')}
                                </label>
                                {transport === 'ssh' && sshMode === 'console' && (
                                    <div className="automation-fields">
                                        <label>
                                            <input
                                                type="checkbox"
                                                aria-label={
                                                    'Command ' + (i + 1) + ' override completion'
                                                }
                                                checked={Boolean(s.ssh?.completion)}
                                                onChange={(event) =>
                                                    edit(s.id, {
                                                        ssh: {
                                                            intent: s.ssh?.intent ?? 'script',
                                                            ...(event.target.checked
                                                                ? {
                                                                      completion: {
                                                                          role: 'shell-prompt',
                                                                          literals:
                                                                              consolePrompts.split(
                                                                                  /\r?\n/,
                                                                              ),
                                                                      },
                                                                  }
                                                                : {}),
                                                        },
                                                    })
                                                }
                                            />
                                            Override completion for this step
                                        </label>
                                        {s.ssh?.completion && (
                                            <>
                                                <label>
                                                    Completion role
                                                    <select
                                                        aria-label={
                                                            'Command ' +
                                                            (i + 1) +
                                                            ' completion role'
                                                        }
                                                        value={s.ssh.completion.role}
                                                        onChange={(event) =>
                                                            edit(s.id, {
                                                                ssh: {
                                                                    intent: s.ssh!.intent,
                                                                    completion: {
                                                                        ...s.ssh!.completion!,
                                                                        role: event.target
                                                                            .value as ConsoleCompletion['role'],
                                                                    },
                                                                },
                                                            })
                                                        }
                                                    >
                                                        <option value="shell-prompt">
                                                            Shell prompt
                                                        </option>
                                                        <option value="intermediate-input-prompt">
                                                            Intermediate input prompt
                                                        </option>
                                                    </select>
                                                </label>
                                                <label>
                                                    Completion alternatives (one per line)
                                                    <textarea
                                                        aria-label={
                                                            'Command ' +
                                                            (i + 1) +
                                                            ' completion alternatives'
                                                        }
                                                        {...fieldProps(s.id + '.completion', true)}
                                                        value={s.ssh.completion.literals.join('\n')}
                                                        rows={2}
                                                        spellCheck={false}
                                                        onChange={(event) =>
                                                            edit(s.id, {
                                                                ssh: {
                                                                    intent: s.ssh!.intent,
                                                                    completion: {
                                                                        ...s.ssh!.completion!,
                                                                        literals:
                                                                            event.target.value.split(
                                                                                /\r?\n/,
                                                                            ),
                                                                    },
                                                                },
                                                            })
                                                        }
                                                    />
                                                    {fieldError(s.id + '.completion')}
                                                </label>
                                            </>
                                        )}
                                    </div>
                                )}
                                {transport === 'serial' && (
                                    <label className="automation-enter-only">
                                        <input
                                            type="checkbox"
                                            aria-label={'Command ' + (i + 1) + ' send Enter only'}
                                            checked={Boolean(s.enterOnly)}
                                            onChange={(e) =>
                                                edit(s.id, {
                                                    enterOnly: e.target.checked,
                                                    ...(e.target.checked ? { command: '' } : {}),
                                                })
                                            }
                                        />
                                        Send Enter only
                                    </label>
                                )}
                            </li>
                        )}
                    </SetupStageFields>
                    <button
                        className="button"
                        disabled={steps.length >= 20}
                        onClick={() => setSteps((list) => [...list, step()])}
                    >
                        Add command
                    </button>
                </div>
                <div
                    className="automation-stage"
                    hidden={guideStep !== 2}
                    role="group"
                    aria-label="Timing"
                >
                    <SetupPanel defer={running && guideStep !== 2}>
                        {() => (
                            <>
                                {' '}
                                <div className="automation-settings">
                                    <div className="automation-fields">
                                        <label>
                                            <span className="automation-field-label">
                                                Timeout (s) <RequiredMark />
                                            </span>
                                            <input
                                                aria-label="Command timeout"
                                                {...fieldProps('timeout', true)}
                                                value={timeout}
                                                onChange={(e) => setTimeoutValue(e.target.value)}
                                            />
                                            {fieldError('timeout')}
                                        </label>
                                        <label>
                                            Run mode
                                            <select
                                                aria-label="Run mode"
                                                value={scheduled ? 'scheduled' : 'immediate'}
                                                disabled={running}
                                                onChange={(e) =>
                                                    changeScheduled(e.target.value === 'scheduled')
                                                }
                                            >
                                                <option value="immediate">Start immediately</option>
                                                <option value="scheduled">
                                                    Start at chosen date and time
                                                </option>
                                            </select>
                                        </label>
                                        <label>
                                            <input
                                                type="checkbox"
                                                checked={repeat}
                                                disabled={running}
                                                onChange={(e) => setRepeat(e.target.checked)}
                                            />
                                            Repeat completed flow
                                        </label>
                                        <label>
                                            <span className="automation-field-label">
                                                Repeat delay (s) {repeat && <RequiredMark />}
                                            </span>
                                            <input
                                                aria-label="Repetition delay"
                                                {...fieldProps('repeat', repeat)}
                                                disabled={!repeat || running}
                                                value={repeatSeconds}
                                                onChange={(e) => setRepeatSeconds(e.target.value)}
                                            />
                                            {fieldError('repeat')}
                                        </label>
                                        <fieldset
                                            className="automation-schedule-fields"
                                            disabled={!scheduled || running}
                                        >
                                            <legend>Chosen start</legend>
                                            <label>
                                                <span className="automation-field-label">
                                                    Start date {scheduled && <RequiredMark />}
                                                </span>
                                                <input
                                                    type="date"
                                                    aria-label="Scheduled start date"
                                                    {...fieldProps('date', scheduled)}
                                                    value={date.split('T')[0]}
                                                    onChange={(e) => {
                                                        setDate(
                                                            e.target.value +
                                                                'T' +
                                                                (date.split('T')[1] || ''),
                                                        );
                                                        setOffset('');
                                                    }}
                                                />
                                                {fieldError('date')}
                                            </label>
                                            <label>
                                                <span className="automation-field-label">
                                                    Start time {scheduled && <RequiredMark />}
                                                </span>
                                                <input
                                                    type="time"
                                                    step="1"
                                                    aria-label="Scheduled start time"
                                                    {...fieldProps('time', scheduled)}
                                                    value={date.split('T')[1] || ''}
                                                    onChange={(e) => {
                                                        setDate(
                                                            (date.split('T')[0] || '') +
                                                                'T' +
                                                                e.target.value,
                                                        );
                                                        setOffset('');
                                                    }}
                                                />
                                                {fieldError('time')}
                                            </label>
                                            <label>
                                                <span className="automation-field-label">
                                                    Timezone {scheduled && <RequiredMark />}
                                                </span>
                                                <select
                                                    aria-label="Start timezone"
                                                    {...fieldProps('zone', scheduled)}
                                                    value={zone}
                                                    onChange={(e) => {
                                                        setZone(e.target.value);
                                                        setOffset('');
                                                    }}
                                                >
                                                    {zoneOptions}
                                                </select>
                                                {fieldError('zone')}
                                            </label>
                                            <label>
                                                <span className="automation-field-label">
                                                    Start clock {scheduled && <RequiredMark />}
                                                </span>
                                                <select
                                                    aria-label="Start clock"
                                                    {...fieldProps('clock', scheduled)}
                                                    value={clockKind}
                                                    onChange={(e) =>
                                                        changeClockKind(
                                                            e.target.value as 'local' | 'device',
                                                        )
                                                    }
                                                >
                                                    <option value="local">Local host clock</option>
                                                    <option value="device">
                                                        Verified device clock
                                                    </option>
                                                </select>
                                                {fieldError('clock')}
                                            </label>
                                            <p className="automation-offset">
                                                {scheduleOptions.matches.length === 1
                                                    ? 'Automatic UTC offset: ' +
                                                      scheduleOptions.matches[0].offset
                                                    : scheduleOptions.matches.length > 1
                                                      ? 'This local time occurs twice. Choose an occurrence.'
                                                      : date
                                                        ? scheduleOptions.error
                                                        : 'Choose a future calendar date and time.'}
                                            </p>
                                            <label>
                                                <span className="automation-field-label">
                                                    Repeated time occurrence{' '}
                                                    {scheduled &&
                                                        scheduleOptions.matches.length > 1 && (
                                                            <RequiredMark />
                                                        )}
                                                </span>
                                                <select
                                                    aria-label="Repeated time occurrence"
                                                    {...fieldProps(
                                                        'offset',
                                                        scheduled &&
                                                            scheduleOptions.matches.length > 1,
                                                    )}
                                                    disabled={scheduleOptions.matches.length < 2}
                                                    value={offset}
                                                    onChange={(e) => setOffset(e.target.value)}
                                                >
                                                    <option value="">
                                                        Choose if this time repeats
                                                    </option>
                                                    {scheduleOptions.matches.map((m, i) => (
                                                        <option key={m.offset} value={m.offset}>
                                                            {i === 0 ? 'Earlier' : 'Later'} · UTC
                                                            {m.offset}
                                                        </option>
                                                    ))}
                                                </select>
                                                {fieldError('offset')}
                                            </label>
                                            <button
                                                className="button"
                                                disabled={
                                                    clockKind !== 'device' ||
                                                    transport !== 'ssh' ||
                                                    !connected ||
                                                    running ||
                                                    sampling
                                                }
                                                onClick={sampleClicked}
                                            >
                                                {sampling ? 'Sampling…' : 'Sample device clock'}
                                            </button>
                                            <p className="automation-note">
                                                {calibration
                                                    ? calibration.source +
                                                      ' · ' +
                                                      calibration.zone +
                                                      ' · uncertainty ±' +
                                                      Math.ceil(calibration.uncertaintyMs) +
                                                      ' ms'
                                                    : 'Device scheduling requires a verified SSH clock sample. Serial uses local time.'}{' '}
                                                Samples refresh while armed.
                                            </p>
                                        </fieldset>
                                        <p className="automation-current-time">
                                            Current{' '}
                                            {clockKind === 'device'
                                                ? 'verified device'
                                                : 'local host'}{' '}
                                            time in {zone}:{' '}
                                            <time aria-label="Current time reference">
                                                {reference}
                                            </time>
                                            .
                                        </p>
                                        {transport === 'ssh' && sshMode !== 'console' && (
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    checked={captureClock}
                                                    onChange={(e) =>
                                                        setCaptureClock(e.target.checked)
                                                    }
                                                />
                                                Capture device time
                                            </label>
                                        )}
                                        {transport === 'ssh' && sshMode === 'console' && (
                                            <p className="automation-note">
                                                Device time capture is unavailable in console mode.
                                                Console records use local receive time.
                                            </p>
                                        )}
                                    </div>
                                </div>
                                <SetupStageFields
                                    as="div"
                                    className="automation-delay-list"
                                    heading="Step delays"
                                    hidden={guideStep !== 2}
                                    steps={steps}
                                >
                                    {(s, i) => (
                                        <label key={s.id} className="automation-delay">
                                            <span className="automation-field-label">
                                                {s.name || 'Command ' + (i + 1)} · delay (s){' '}
                                                <RequiredMark />
                                            </span>
                                            <input
                                                aria-label={'Command ' + (i + 1) + ' delay'}
                                                {...fieldProps(s.id + '.delay', true)}
                                                type="text"
                                                inputMode="decimal"
                                                value={delayDraft[s.id] ?? String(s.delaySeconds)}
                                                onChange={(e) => {
                                                    const text = e.target.value;
                                                    setDelayDraft((v) => ({ ...v, [s.id]: text }));
                                                    edit(s.id, {
                                                        delaySeconds:
                                                            /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)
                                                                ? Number(text)
                                                                : NaN,
                                                    });
                                                }}
                                            />
                                            {fieldError(s.id + '.delay')}
                                        </label>
                                    )}
                                </SetupStageFields>
                            </>
                        )}
                    </SetupPanel>
                </div>
                <div
                    className="automation-stage"
                    hidden={guideStep !== 3}
                    role="group"
                    aria-label="Review and run"
                >
                    {' '}
                    <details className="automation-preview" open>
                        <summary>Next-run draft preview</summary>
                        <p>
                            {transport === 'ssh'
                                ? sshMode === 'console'
                                    ? 'Persistent console · '
                                    : 'Independent script · '
                                : ''}
                            {plan?.start
                                ? 'Start ' +
                                  new Date(plan.start.epochMs).toISOString() +
                                  ' · ' +
                                  plan.start.zone +
                                  (plan.start.utcOffset ? ' UTC' + plan.start.utcOffset : '') +
                                  ' · ' +
                                  plan.start.clock +
                                  ' clock'
                                : scheduled
                                  ? 'Scheduled start draft: ' + date + ' in ' + zone
                                  : 'Immediate start'}{' '}
                            ·{' '}
                            {repeat
                                ? 'Start flow repeats after ' +
                                  repeatSeconds +
                                  ' seconds; Run once executes one flow'
                                : 'one flow'}{' '}
                            · timeout {timeout}s
                        </p>
                        {commandPreview}
                        <small className="automation-note">
                            {transport === 'ssh' && sshMode === 'console'
                                ? 'Escapes show the exact console request. One owned shell spans every step and repeat. Prompt observation does not establish an exit status.'
                                : 'Escapes shown above. Original text and the selected line ending are sent.'}
                        </small>
                    </details>
                    {fieldIssues.length > 0 && (
                        <div className="automation-validation-actions">
                            <p>
                                Fix {fieldIssues.length}{' '}
                                {fieldIssues.length === 1 ? 'field' : 'fields'} to run.
                            </p>
                            <button
                                className="button secondary"
                                disabled={running || captureActionBusy || props.blocked}
                                onClick={() => focusIssue(fieldIssues[0])}
                            >
                                Fix required fields
                            </button>
                        </div>
                    )}
                    <div className="automation-run-actions">
                        {' '}
                        <button
                            className="button"
                            disabled={
                                Boolean(validation) ||
                                fieldIssues.length > 0 ||
                                running ||
                                captureActionBusy ||
                                !connected ||
                                props.busy ||
                                props.blocked
                            }
                            onClick={() => start(true)}
                        >
                            {scheduled ? 'Run once at scheduled time' : 'Run once'}
                        </button>
                        <button
                            className="button primary"
                            disabled={
                                Boolean(validation) ||
                                fieldIssues.length > 0 ||
                                running ||
                                captureActionBusy ||
                                !connected ||
                                props.busy ||
                                props.blocked
                            }
                            onClick={() => start()}
                        >
                            <Play size={16} aria-hidden="true" focusable="false" />
                            Start flow
                        </button>
                    </div>
                    <small className="automation-note">
                        Cancel disarms queued steps and repetitions and requests active
                        cancellation. Commands already sent may continue on the device.
                    </small>
                    {transport === 'ssh' && connected && !props.transport?.automationStream && (
                        <p role="status" className="automation-warning">
                            Update the desktop app or gateway to enable full SSH capture.
                        </p>
                    )}
                    {!connected && (
                        <button
                            className="button secondary"
                            onClick={transport === 'ssh' ? props.onConnect : props.onSerial}
                        >
                            {transport === 'ssh' ? 'SSH connection' : 'Serial controls'}
                        </button>
                    )}
                </div>
                {(error || summaryIssue || (guideStep === 3 && validation)) && (
                    <p className="error-banner" role="alert">
                        {error || summaryIssue?.message || validation}
                    </p>
                )}
                <div className="automation-guide-footer">
                    <button
                        className="button secondary"
                        disabled={guideStep === 0 || props.blocked}
                        onClick={() => setGuideStep((s) => Math.max(0, s - 1))}
                    >
                        Back
                    </button>
                    {guideStep < 3 && (
                        <button
                            className="button primary"
                            disabled={props.blocked}
                            onClick={nextStage}
                        >
                            Next: {GUIDE_STEPS[guideStep + 1]}
                        </button>
                    )}
                </div>
            </div>
            <StoredSerialResults
                visible={props.visible && transport === 'serial'}
                running={running || (captureActionBusy && !captureOwners.current.has('serial'))}
                epoch={catalogRevision}
                headingRef={resultsHeading}
                headerOffset={headerOffset}
                onBusy={captureBusy.serial}
            />
            <StoredSerialResults
                transport="ssh"
                visible={props.visible && transport === 'ssh' && sshMode !== 'console'}
                running={running || (captureActionBusy && !captureOwners.current.has('ssh'))}
                epoch={catalogRevision}
                headingRef={resultsHeading}
                headerOffset={headerOffset}
                onBusy={captureBusy.ssh}
            />
            <StoredConsoleResults
                admissionRef={consoleResultsAdmission}
                visible={props.visible && transport === 'ssh' && sshMode === 'console'}
                running={running || (captureActionBusy && !captureOwners.current.has('console'))}
                epoch={catalogRevision}
                headingRef={resultsHeading}
                headerOffset={headerOffset}
                onBusy={captureBusy.console}
            />
            {transport === 'ssh' && rows.length > 0 && (
                <>
                    <div className="automation-results-heading">
                        <h2
                            id="automation-results-title"
                            style={{ scrollMarginTop: headerOffset }}
                            ref={resultsHeading}
                            tabIndex={-1}
                        >
                            Results
                        </h2>
                        <span>
                            {rows.length} retained · {store.current.evicted} evicted · max{' '}
                            {AUTOMATION_LIMITS.rows} rows / 8 MiB
                        </span>
                        <button
                            className="button danger"
                            disabled={running || !rows.length}
                            onClick={() => {
                                store.current.clear();
                                setRows([]);
                                setSelected(new Set());
                            }}
                        >
                            <BrushCleaning size={16} aria-hidden="true" focusable="false" />
                            Clear retained results
                        </button>
                    </div>
                    <div className="automation-fields">
                        <label>
                            Search
                            <input
                                aria-label="Search automation results"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                            />
                        </label>
                        <label>
                            Status
                            <select
                                aria-label="Result completion filter"
                                value={status}
                                onChange={(e) => setStatus(e.target.value)}
                            >
                                <option value="all">All</option>
                                {[
                                    'exit',
                                    'signalled',
                                    'uncertain-close',
                                    'prompt-observed',
                                    'timeout',
                                    'cancelled',
                                    'transport-error',
                                    'output-limit',
                                ].map((x) => (
                                    <option key={x}>{x}</option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Command
                            <select
                                aria-label="Result command filter"
                                value={commandFilter}
                                onChange={(e) => setCommandFilter(e.target.value)}
                            >
                                <option value="all">All</option>
                                {[...new Set(rows.map((r) => r.name))].map((x) => (
                                    <option key={x}>{x}</option>
                                ))}
                            </select>
                        </label>
                        <label>
                            Display timestamps
                            <select
                                aria-label="Result timestamp clock"
                                value={displayClock}
                                onChange={(e) => setDisplayClock(e.target.value)}
                            >
                                <option value="local">Local host</option>
                                <option value="device">Device observation</option>
                            </select>
                        </label>
                    </div>
                    <div
                        className="automation-results"
                        ref={viewport}
                        onScroll={() => {
                            const el = viewport.current!;
                            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
                            if (follow.current) setNewRows(0);
                        }}
                    >
                        <table>
                            <thead>
                                <tr>
                                    <th>Select</th>
                                    <th>Time</th>
                                    <th>Command</th>
                                    <th>Completion</th>
                                    <th>Duration</th>
                                    <th>Exit</th>
                                    <th>Output</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtered.map((r) => (
                                    <tr key={r.id}>
                                        <td>
                                            <input
                                                aria-label={'Select result ' + r.name + ' ' + r.id}
                                                type="checkbox"
                                                checked={selected.has(r.id)}
                                                onChange={(e) =>
                                                    setSelected((list) => {
                                                        const next = new Set(list);
                                                        if (e.target.checked) next.add(r.id);
                                                        else next.delete(r.id);
                                                        return next;
                                                    })
                                                }
                                            />
                                        </td>
                                        <td>
                                            <time
                                                dateTime={
                                                    displayClock === 'local'
                                                        ? r.startedAt
                                                        : r.deviceTime?.value
                                                }
                                                title={
                                                    displayClock === 'local'
                                                        ? r.startedAt
                                                        : undefined
                                                }
                                            >
                                                {displayClock === 'local'
                                                    ? new Date(r.startedAt).toLocaleString(
                                                          undefined,
                                                          {
                                                              timeZone: r.localZone,
                                                          },
                                                      )
                                                    : (r.deviceTime?.value ?? 'Unavailable')}
                                            </time>
                                            <small>
                                                {displayClock === 'local'
                                                    ? r.localZone
                                                    : (r.deviceTime?.source ??
                                                      'No verified device observation')}
                                            </small>
                                        </td>
                                        <td>
                                            {r.name}
                                            <small>
                                                {r.transport} · flow step {r.ordinal}
                                            </small>
                                        </td>
                                        <td>
                                            {r.completion}
                                            {r.termination ? ' · ' + r.termination.signal : ''}
                                            {r.truncated ? ' · truncated' : ''}
                                        </td>
                                        <td>{Math.round(r.durationMs)} ms</td>
                                        <td>{r.exitCode ?? 'Unavailable'}</td>
                                        <td>
                                            <details>
                                                <summary>
                                                    {(r.stdout || r.stderr || 'No output').slice(
                                                        0,
                                                        100,
                                                    )}
                                                </summary>
                                                {r.termination && (
                                                    <p>
                                                        Signal: {r.termination.signal} · core dump:{' '}
                                                        {r.termination.coreDumped === null
                                                            ? 'unavailable'
                                                            : String(r.termination.coreDumped)}{' '}
                                                        ·{' '}
                                                        {r.termination.message ??
                                                            'No termination message reported'}
                                                        {r.termination.truncated
                                                            ? ' (termination evidence truncated)'
                                                            : ''}
                                                    </p>
                                                )}
                                                <strong>Command</strong>
                                                <pre>{r.command}</pre>
                                                <strong>Received output</strong>
                                                <pre className="automation-received-output">
                                                    {formatReceivedOutput(r)}
                                                </pre>
                                                <details>
                                                    <summary>Raw aggregate output</summary>
                                                    <strong>Output</strong>
                                                    <pre>{r.stdout}</pre>
                                                    <strong>Error output</strong>
                                                    <pre>{r.stderr}</pre>
                                                </details>
                                                <button
                                                    className="button"
                                                    onClick={() => {
                                                        void (
                                                            window.diagnosticHub?.copyText
                                                                ? window.diagnosticHub.copyText(
                                                                      r.stdout,
                                                                  )
                                                                : navigator.clipboard.writeText(
                                                                      r.stdout,
                                                                  )
                                                        ).catch((e) => setError(String(e)));
                                                    }}
                                                >
                                                    Copy output
                                                </button>
                                            </details>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        {!filtered.length && <p>No retained matching results.</p>}
                    </div>
                    {newRows > 0 && (
                        <button
                            className="button"
                            onClick={() => {
                                follow.current = true;
                                setNewRows(0);
                                if (viewport.current)
                                    viewport.current.scrollTop = viewport.current.scrollHeight;
                            }}
                        >
                            {newRows} new results · jump to latest
                        </button>
                    )}
                    <div className="automation-fields">
                        <label>
                            Export scope
                            <select
                                aria-label="Automation export scope"
                                value={scope}
                                onChange={(e) => setScope(e.target.value)}
                            >
                                <option value="filtered">Filtered ({filtered.length})</option>
                                <option value="selected">
                                    Selected ({rows.filter((r) => selected.has(r.id)).length})
                                </option>
                                <option value="all">All retained ({rows.length})</option>
                            </select>
                        </label>
                        <label>
                            Format
                            <select
                                aria-label="Automation export format"
                                value={format}
                                onChange={(e) => setFormat(e.target.value as ExportFormat)}
                            >
                                <option value="json">JSON · exact retained text/raw bytes</option>
                                <option value="csv">CSV · formula-safe cells</option>
                                <option value="markdown">Markdown</option>
                                <option value="text">Plain text</option>
                            </select>
                        </label>
                        <button
                            className="button"
                            disabled={!chosen.length}
                            onClick={exportClicked}
                        >
                            Download QA results
                        </button>
                    </div>
                    <p className="automation-warning">
                        Review for secrets. Exports cover retained rows only; evicted rows cannot be
                        recovered.
                    </p>
                </>
            )}
        </section>
    );
}
