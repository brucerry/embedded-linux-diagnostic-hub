/* Private X11 observer: only its own connection may time out. */
#define _GNU_SOURCE
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <X11/extensions/XRes.h>
#include <errno.h>
#include <limits.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/socket.h>
#include <unistd.h>

static int xfailed;
static int xerror(Display *d, XErrorEvent *e) {
    (void)d;
    (void)e;
    xfailed = 1;
    return 0;
}

static unsigned long decimal(const char *s) {
    if (!*s || strspn(s, "0123456789") != strlen(s)) return 0;
    errno = 0;
    unsigned long value = strtoul(s, NULL, 10);
    return errno ? 0 : value;
}

static int live(unsigned long pid, unsigned long birth) {
    char name[64], buffer[8193];
    struct stat owner;
    int n = snprintf(name, sizeof name, "/proc/%lu", pid);
    if (n < 0 || (size_t)n >= sizeof name || lstat(name, &owner) != 0 ||
        !S_ISDIR(owner.st_mode) || owner.st_uid != geteuid())
        return 0;
    n = snprintf(name, sizeof name, "/proc/%lu/stat", pid);
    if (n < 0 || (size_t)n >= sizeof name) return 0;
    FILE *f = fopen(name, "r");
    if (!f) return 0;
    size_t got = fread(buffer, 1, sizeof buffer - 1, f);
    int bad = ferror(f) || !feof(f);
    if (fclose(f) != 0 || !got || bad) return 0;
    buffer[got] = '\0';
    char *end = strrchr(buffer, ')');
    if (!end || end[1] != ' ') return 0;
    char *context = NULL;
    char *part = strtok_r(end + 2, " \n", &context);
    if (!part || strspn(part, "ZXx") == strlen(part)) return 0;
    for (int index = 1; index <= 19; ++index) {
        part = strtok_r(NULL, " \n", &context);
        if (!part) return 0;
    }
    return decimal(part) == birth;
}

static int same_namespace(const char *path, unsigned long dev, unsigned long ino) {
    struct stat ns;
    return stat(path, &ns) == 0 && (unsigned long)ns.st_dev == dev &&
           (unsigned long)ns.st_ino == ino;
}

static int process_namespace(unsigned long pid, unsigned long dev, unsigned long ino) {
    char path[64];
    int n = snprintf(path, sizeof path, "/proc/%lu/ns/net", pid);
    return n >= 0 && (size_t)n < sizeof path && same_namespace(path, dev, ino);
}

static int local_peer(Display *d, unsigned long server) {
    int sock = ConnectionNumber(d);
    struct ucred cred;
    struct sockaddr_storage peer;
    socklen_t size = sizeof cred, peer_size = sizeof peer;
    return getpeername(sock, (struct sockaddr *)&peer, &peer_size) == 0 &&
           peer.ss_family == AF_UNIX &&
           getsockopt(sock, SOL_SOCKET, SO_PEERCRED, &cred, &size) == 0 &&
           size == sizeof cred && cred.pid == (pid_t)server && cred.uid == geteuid();
}

static void timeout_observer(int signo) {
    (void)signo;
    /* _exit only closes this helper's connection, releasing any server grab.
       It cannot undo a previously sent ClientMessage. Caller marks uncertainty. */
    _exit(124);
}

static int xres_pid(Display *d, Window w, unsigned long pid) {
    XResClientIdSpec spec = { .client = w, .mask = XRES_CLIENT_ID_PID_MASK };
    long count = 0;
    XResClientIdValue *ids = NULL;
    int rc = XResQueryClientIds(d, 1, &spec, &count, &ids);
    int good = rc == Success && count == 1 && ids != NULL &&
               XResGetClientPid(&ids[0]) == (pid_t)pid;
    if (ids && count >= 0) XResClientIdsDestroy(count, ids);
    return good;
}

/* 0: not the declared target; 1: server confirms the exact target; -1: conflict. */
static int owned_window(Display *d, Window w, Atom pid_atom, unsigned long pid) {
    Atom type;
    int format;
    unsigned long count, tail;
    unsigned char *payload = NULL;
    XWindowAttributes attrs;
    int good = 0;
    if (XGetWindowProperty(d, w, pid_atom, 0, 1, False, XA_CARDINAL,
                           &type, &format, &count, &tail, &payload) == Success &&
        type == XA_CARDINAL && format == 32 && count == 1 && tail == 0 && payload &&
        *(unsigned long *)payload == pid &&
        XGetWindowAttributes(d, w, &attrs) && attrs.map_state == IsViewable)
        good = xres_pid(d, w, pid) ? 1 : -1;
    if (payload) XFree(payload);
    return good;
}

int main(int argc, char **argv) {
    int holding = argc == 5 && strcmp(argv[1], "hold") == 0;
    int closing = argc == 8 && strcmp(argv[1], "close") == 0;
    if ((!holding && !closing && (argc != 7 || strcmp(argv[1], "probe") != 0)) ||
        geteuid() == 0)
        return 2;
    unsigned long pid = holding ? 0 : decimal(argv[2]);
    unsigned long birth = holding ? 0 : decimal(argv[3]);
    unsigned long server = decimal(argv[holding ? 2 : 4]);
    const char *dev_value = argv[holding ? 3 : 5];
    char *end = NULL;
    errno = 0;
    unsigned long dev = strtoul(dev_value, &end, 10);
    if (!*dev_value || strspn(dev_value, "0123456789") != strlen(dev_value) ||
        errno || !end || *end)
        return 2;
    unsigned long ino = decimal(argv[holding ? 4 : 6]);
    unsigned long requested = closing ? decimal(argv[7]) : 0;
    if (!server || server > INT_MAX || !ino || !same_namespace("/proc/self/ns/net", dev, ino) ||
        !process_namespace(server, dev, ino) ||
        (!holding && (!pid || pid > INT_MAX || !birth || !live(pid, birth) ||
                      !process_namespace(pid, dev, ino))) ||
        (closing && !requested))
        return 2;
    struct sigaction sa = { 0 };
    sa.sa_handler = timeout_observer;
    if (sigemptyset(&sa.sa_mask) || sigaction(SIGALRM, &sa, NULL)) return 2;
    alarm(4);
    Display *d = XOpenDisplay(NULL);
    if (!d) return 2;
    XSetErrorHandler(xerror);
    int event_base, error_base, major = 0, minor = 0;
    if (!local_peer(d, server) ||
        !XResQueryExtension(d, &event_base, &error_base) ||
        !XResQueryVersion(d, &major, &minor) ||
        (major < 1 || (major == 1 && minor < 2))) {
        XCloseDisplay(d);
        return 2;
    }
    if (holding) {
        XSync(d, False);
        if (xfailed || fputs("ready\n", stdout) == EOF || fflush(stdout) == EOF) return 2;
        alarm(0);
        /* EOF or a broken control stream never grants teardown authority. */
        if (getchar() != 'R' || getchar() != EOF || ferror(stdin)) {
            for (;;) pause();
        }
        alarm(4);
        XCloseDisplay(d);
        return xfailed ? 2 : 0;
    }

    Window root = DefaultRootWindow(d), actual_root, parent, *children = NULL, target = 0;
    unsigned int count = 0, matches = 0, protocols = 0;
    Atom pid_atom = XInternAtom(d, "_NET_WM_PID", True);
    Atom protocol = XInternAtom(d, "WM_PROTOCOLS", True);
    Atom ordinary_quit = XInternAtom(d, "WM_DELETE_WINDOW", True);
    int valid = 0, uncertain = 0;
    if (closing) XGrabServer(d);
    if (pid_atom != None && protocol != None && ordinary_quit != None) {
        if (!XQueryTree(d, root, &actual_root, &parent, &children, &count) ||
            actual_root != root || count > 256) {
            uncertain = 1;
        } else {
            for (unsigned int i = 0; i < count; ++i) {
                int match = owned_window(d, children[i], pid_atom, pid);
                if (match < 0) uncertain = 1;
                if (match != 1) continue;
                target = children[i];
                ++matches;
            }
            Atom *supported = NULL;
            int size = 0;
            if (matches == 1 && (!closing || requested == target) &&
                XGetWMProtocols(d, target, &supported, &size)) {
                if (size < 0 || size > 32 || (size && !supported)) uncertain = 1;
                else {
                    for (int i = 0; i < size; ++i)
                        if (supported[i] == ordinary_quit) ++protocols;
                    valid = protocols == 1;
                }
            }
            if (supported) XFree(supported);
        }
    }
    if (children) XFree(children);
    XSync(d, False);
    uncertain = uncertain || xfailed || matches > 1 || protocols > 1 ||
                !live(pid, birth) || !process_namespace(pid, dev, ino) ||
                !process_namespace(server, dev, ino);
    if (valid && !uncertain && closing) {
        XEvent event;
        memset(&event, 0, sizeof event);
        event.xclient.type = ClientMessage;
        event.xclient.display = d;
        event.xclient.window = target;
        event.xclient.message_type = protocol;
        event.xclient.format = 32;
        event.xclient.data.l[0] = (long)ordinary_quit;
        event.xclient.data.l[1] = CurrentTime;
        valid = XSendEvent(d, target, False, NoEventMask, &event) != 0;
        XSync(d, False);
    }
    if (closing) XUngrabServer(d);
    XSync(d, False);
    XCloseDisplay(d);
    if (uncertain || xfailed || (closing && !valid)) return 2;
    if (!valid) return 1;
    if (printf("%lu\n", (unsigned long)target) < 0 || fflush(stdout) == EOF) return 2;
    return 0;
}
