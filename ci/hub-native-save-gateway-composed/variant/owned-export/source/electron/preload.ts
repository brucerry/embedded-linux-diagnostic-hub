import { validateCapture } from '../shared/automation';
import { contextBridge, ipcRenderer } from 'electron';
import type { ConnectOptions, DesktopBridge, HostKeyVerification, Snapshot } from '../shared/types';
import type { TerminalEvent } from '../shared/terminal';
import { captureRpcRequest } from '../shared/capture-rpc';
import {ownedExportRequest} from '../shared/test-build-owned-export-request';
import { streamRequest } from '../shared/ssh-stream-rpc';
import { consoleRpcRequest } from '../shared/console-rpc';
import { consoleArchiveRequest } from '../shared/console-archive-rpc';

// Diagnostic opt-in only; no IPC, process data or privileged methods are exposed.
if (process.argv.includes('--hub-launch-timing'))
    contextBridge.exposeInMainWorld('__hubLaunchTimingEnabled', true);

let automationConnection = '';
const bridge: DesktopBridge = {
    consoleStorage: (request) =>
        ipcRenderer.invoke('hub:console-storage', consoleArchiveRequest(request)),
    automationConsole: (request) =>
        ipcRenderer.invoke('hub:automation-console', consoleRpcRequest(request)),
    automationStream: (request) =>
        ipcRenderer.invoke('hub:automation-stream', streamRequest(request)),
    captureStorage: (request) => ipcRenderer.invoke('hub:capture', captureRpcRequest(request)),
    ...(process.argv.includes('--hub-test-owned-export')?{
        testBuildOwnedExport:(request)=>{
            const v=ownedExportRequest(request);
            return ipcRenderer.invoke('hub:capture',v.action==='cancel'
                ? {op:'export-cancel-owned',operationId:v.operationId}
                : {...v.operation,op:'export-start-owned',operationId:v.operationId});
        },
    }:{}),
    acquireAutomationActivity: () => ipcRenderer.invoke('hub:automation-activity-acquire'),
    releaseAutomationActivity: (id) => ipcRenderer.invoke('hub:automation-activity-release', id),
    onAutomationInterrupted: (callback) => {
        const listener = (_event: unknown, reason: string) => callback(reason);
        ipcRenderer.on('hub:automation-interrupted', listener);
        return () => ipcRenderer.removeListener('hub:automation-interrupted', listener);
    },
    automationConnection: () => automationConnection,
    runAutomation: async (request) =>
        validateCapture(await ipcRenderer.invoke('hub:automation-run', request)),
    cancelAutomation: (id, connection) =>
        ipcRenderer.invoke('hub:automation-cancel', id, connection),
    onSerialChooser: (callback) => {
        const listener = (
            _event: unknown,
            value: import('../shared/serial').SerialChooser | null,
        ) => callback(value);
        ipcRenderer.on('hub:serial-chooser', listener);
        return () => {
            ipcRenderer.removeListener('hub:serial-chooser', listener);
        };
    },
    selectSerialPort: (id, portId) => ipcRenderer.invoke('hub:serial-select', id, portId),
    onSerialQuiesce: (callback) => {
        const listener = (_event: unknown, id: string) => callback(id);
        ipcRenderer.on('hub:serial-quiesce', listener);
        return () => {
            ipcRenderer.removeListener('hub:serial-quiesce', listener);
        };
    },
    acknowledgeSerialQuiesce: (id) => ipcRenderer.invoke('hub:serial-cleanup-ack', id),
    onWindowRestored: (callback) => {
        const listener = () => callback();
        ipcRenderer.on('hub:window-restored', listener);
        return () => ipcRenderer.removeListener('hub:window-restored', listener);
    },
    openTerminal: (request) => ipcRenderer.invoke('hub:terminal-open', request),
    writeTerminal: (id, data) => ipcRenderer.invoke('hub:terminal-input', id, data),
    resizeTerminal: (id, size) => ipcRenderer.invoke('hub:terminal-resize', id, size),
    closeTerminal: (id) => ipcRenderer.invoke('hub:terminal-close', id),
    acknowledgeTerminal: (id, sequence) => ipcRenderer.invoke('hub:terminal-ack', id, sequence),
    onTerminalEvent: (callback) => {
        const listener = (_event: unknown, event: TerminalEvent) => {
            void callback(event);
        };
        ipcRenderer.on('hub:terminal-event', listener);
        return () => ipcRenderer.removeListener('hub:terminal-event', listener);
    },
    checkUpdates: (includePrereleases) =>
        ipcRenderer.invoke('hub:check-updates', includePrereleases),
    readUpdateInfo: () => ipcRenderer.invoke('hub:read-update-info'),
    openUpdateFolder: (target) => ipcRenderer.invoke('hub:open-update-folder', target),
    copyUpdatePath: (target) => ipcRenderer.invoke('hub:copy-update-path', target),
    startUpdate: (request) => ipcRenderer.invoke('hub:start-update', request),
    readUpdateReport: () => ipcRenderer.invoke('hub:read-update-report'),
    acknowledgeUpdateReport: (id) => ipcRenderer.invoke('hub:acknowledge-update-report', id),
    clearSessionData: () => ipcRenderer.invoke('hub:clear-session-data'),
    onUpdateProgress: (callback) => {
        const listener = (
            _event: unknown,
            progress: import('../shared/types').UpdateProgress | string,
        ) => callback(progress);
        ipcRenderer.on('hub:update-progress', listener);
        return () => ipcRenderer.removeListener('hub:update-progress', listener);
    },
    confirmHostKey: (id, accepted) => ipcRenderer.invoke('hub:confirm-host-key', id, accepted),
    onHostKeyVerification: (callback) => {
        const listener = (_event: unknown, request: HostKeyVerification | null) =>
            callback(request);
        ipcRenderer.on('hub:verify-host-key', listener);
        return () => ipcRenderer.removeListener('hub:verify-host-key', listener);
    },
    connect: async (options: ConnectOptions, attemptId?: string) => {
        const result = await ipcRenderer.invoke('hub:connect', options, attemptId);
        if (result?.ok === false) throw new Error(`HUB_CONNECTION_FAILURE:${result.code}`);
        automationConnection = result?.connection ?? '';
    },
    cancelConnect: (attemptId) => ipcRenderer.invoke('hub:cancel-connect', attemptId),
    disconnect: async () => {
        await ipcRenderer.invoke('hub:disconnect');
        automationConnection = '';
    },
    collect: (options) => ipcRenderer.invoke('hub:collect', options),
    readDeviceClock: (connection) => ipcRenderer.invoke('hub:device-clock', connection),
    copyText: (command: string) => ipcRenderer.invoke('hub:copy-text', command),
    readClipboard: () => ipcRenderer.invoke('hub:read-clipboard'),
    openRepository: () => ipcRenderer.invoke('hub:open-repository'),
    openReleases: () => ipcRenderer.invoke('hub:open-releases'),
    pickKey: () => ipcRenderer.invoke('hub:pick-key'),
    exportReport: (importedSnapshot?: Snapshot, id?: string) =>
        ipcRenderer.invoke('hub:export', importedSnapshot, id),
    cancelReportExport: (id) => ipcRenderer.invoke('hub:cancel-report-export', id),
    reportExportStatus: () => ipcRenderer.invoke('hub:report-export-status'),
    onReportExportStatus: (callback) => {
        const listener = (
            _event: unknown,
            status: import('../shared/report-export').ReportExportStatus,
        ) => callback(status);
        ipcRenderer.on('hub:report-export-status', listener);
        return () => ipcRenderer.removeListener('hub:report-export-status', listener);
    },
    onDisconnected: (callback) => {
        const listener = (_event: unknown, reason?: 'update') => {
            automationConnection = '';
            callback(reason);
        };
        ipcRenderer.on('hub:disconnected', listener);
        return () => ipcRenderer.removeListener('hub:disconnected', listener);
    },
};
contextBridge.exposeInMainWorld('diagnosticHub', bridge);
