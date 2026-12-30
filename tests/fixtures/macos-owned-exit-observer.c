/* Independent, read-only kernel observations of the process instances sampled before quit. */
#include <errno.h>
#include <inttypes.h>
#include <libproc.h>
#include <limits.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/event.h>
#include <sys/proc_info.h>
#include <time.h>
#include <unistd.h>

#define MAX_PROCESSES 32
#define EXIT_WINDOW_SECONDS 25

struct target {
    struct proc_bsdinfo identity;
    unsigned int notes;
    bool exited;
    const char *absence;
};

static int refusal(const char *stage) {
    fprintf(stderr, "MAC_OBSERVED_EXIT_REFUSAL=%s\n", stage);
    return 2;
}

static bool read_identity(pid_t pid, struct proc_bsdinfo *info) {
    memset(info, 0, sizeof(*info));
    const int size = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, info, sizeof(*info));
    return size == (int)sizeof(*info) && info->pbi_pid == (uint32_t)pid &&
           info->pbi_start_tvsec > 0 && info->pbi_start_tvusec < 1000000;
}

static bool same_instance(const struct proc_bsdinfo *a, const struct proc_bsdinfo *b) {
    return a->pbi_pid == b->pbi_pid && a->pbi_start_tvsec == b->pbi_start_tvsec &&
           a->pbi_start_tvusec == b->pbi_start_tvusec;
}

static bool root_image_matches(pid_t pid, const char *expected) {
    char image[PROC_PIDPATHINFO_MAXSIZE] = {0};
    return proc_pidpath(pid, image, sizeof(image)) > 0 && strcmp(image, expected) == 0;
}

static bool arm_exit(int queue, const struct proc_bsdinfo *expected) {
    struct kevent change, receipt;
    const struct timespec immediate = {0};
    EV_SET(&change, expected->pbi_pid, EVFILT_PROC, EV_ADD | EV_ONESHOT | EV_RECEIPT,
           NOTE_EXIT, 0, NULL);
    struct proc_bsdinfo after;
    return kevent(queue, &change, 1, &receipt, 1, &immediate) == 1 &&
           receipt.ident == expected->pbi_pid && receipt.filter == EVFILT_PROC &&
           (receipt.flags & EV_ERROR) && receipt.data == 0 &&
           read_identity((pid_t)expected->pbi_pid, &after) && same_instance(expected, &after) &&
           expected->pbi_ppid == after.pbi_ppid;
}

static bool gather(int queue, pid_t root, struct target *targets, size_t *count) {
    if (!read_identity(root, &targets[0].identity)) return false;
    *count = 1;
    for (size_t i = 0; i < *count; i++) {
        const struct proc_bsdinfo *parent = &targets[i].identity;
        if (!arm_exit(queue, parent)) return false;
        pid_t children[MAX_PROCESSES];
        const int found = proc_listchildpids((pid_t)parent->pbi_pid, children, sizeof(children));
        if (found < 0 || found >= MAX_PROCESSES || *count + (size_t)found > MAX_PROCESSES)
            return false;
        for (int j = 0; j < found; j++) {
            const pid_t child = children[j];
            if (child <= 1) return false;
            for (size_t k = 0; k < *count; k++)
                if (targets[k].identity.pbi_pid == (uint32_t)child) return false;
            struct proc_bsdinfo *sample = &targets[*count].identity;
            if (!read_identity(child, sample) || sample->pbi_ppid != parent->pbi_pid) return false;
            (*count)++;
        }
        struct proc_bsdinfo after;
        if (!read_identity((pid_t)parent->pbi_pid, &after) || !same_instance(parent, &after))
            return false;
    }
    return *count > 1;
}

static bool wait_exits(int queue, struct target *targets, size_t count) {
    const uint64_t deadline = clock_gettime_nsec_np(CLOCK_MONOTONIC) +
                              EXIT_WINDOW_SECONDS * UINT64_C(1000000000);
    for (size_t received = 0; received < count;) {
        const uint64_t now = clock_gettime_nsec_np(CLOCK_MONOTONIC);
        if (now >= deadline) return false;
        const uint64_t between = deadline - now;
        const struct timespec timeout = { .tv_sec = (time_t)(between / UINT64_C(1000000000)),
                                          .tv_nsec = (long)(between % UINT64_C(1000000000)) };
        struct kevent event;
        const int returned = kevent(queue, NULL, 0, &event, 1, &timeout);
        if (returned == -1 && errno == EINTR) continue;
        if (returned != 1 || event.filter != EVFILT_PROC || (event.flags & EV_ERROR) ||
            !(event.fflags & NOTE_EXIT)) return false;
        size_t i = 0;
        while (i < count && targets[i].identity.pbi_pid != event.ident) i++;
        if (i == count || targets[i].exited) return false;
        targets[i].exited = true;
        targets[i].notes = event.fflags;
        received++;
    }
    return true;
}

static bool wait_absence(struct target *targets, size_t count) {
    for (unsigned int attempt = 0; attempt < 80; attempt++) {
        size_t absent = 0;
        for (size_t i = 0; i < count; i++) {
            struct proc_bsdinfo now = {0};
            errno = 0;
            const int size = proc_pidinfo((int)targets[i].identity.pbi_pid, PROC_PIDTBSDINFO,
                                          0, &now, sizeof(now));
            if (size == 0 && errno == ESRCH) targets[i].absence = "pid-absent";
            else if (size == (int)sizeof(now) && now.pbi_pid == targets[i].identity.pbi_pid &&
                     now.pbi_start_tvsec > 0 && now.pbi_start_tvusec < 1000000) {
                targets[i].absence = same_instance(&targets[i].identity, &now) ? NULL : "pid-reused";
            } else return false;
            if (targets[i].absence) absent++;
        }
        if (absent == count) return true;
        usleep(25000);
    }
    return false;
}

int main(int argc, char **argv) {
    if (argc != 3 || argv[2][0] != '/' || argv[1][0] < '1' || argv[1][0] > '9')
        return refusal("argument");
    char *end = NULL;
    errno = 0;
    const long selected = strtol(argv[1], &end, 10);
    if (errno || !end || *end || selected <= 1 || selected > INT_MAX) return refusal("pid");
    const pid_t root = (pid_t)selected;
    const int queue = kqueue();
    if (queue == -1) return refusal("kqueue");
    struct target targets[MAX_PROCESSES] = {0};
    size_t count = 0;
    if (!root_image_matches(root, argv[2]) || !gather(queue, root, targets, &count) ||
        !root_image_matches(root, argv[2])) return refusal("arm");
    printf("{\"phase\":\"armed\",\"root\":%d,\"processes\":[", root);
    for (size_t i = 0; i < count; i++) {
        const struct proc_bsdinfo *p = &targets[i].identity;
        printf("%s{\"pid\":%u,\"parentPid\":%u,\"startSeconds\":%" PRIu64 ",\"startMicros\":%" PRIu64 "}",
               i ? "," : "", p->pbi_pid, p->pbi_ppid, (uint64_t)p->pbi_start_tvsec,
               (uint64_t)p->pbi_start_tvusec);
    }
    if (puts("]}") == EOF || fflush(stdout) == EOF) return refusal("arm-output");
    if (!wait_exits(queue, targets, count)) return refusal("exit-events");
    if (!wait_absence(targets, count)) return refusal("absence");
    if (close(queue) == -1) return refusal("queue-close");
    printf("{\"phase\":\"retired\",\"root\":%d,\"processes\":[", root);
    for (size_t i = 0; i < count; i++)
        printf("%s{\"pid\":%u,\"notes\":%u,\"absence\":\"%s\"}", i ? "," : "",
               targets[i].identity.pbi_pid, targets[i].notes, targets[i].absence);
    return puts("]}") == EOF || fflush(stdout) == EOF ? refusal("exit-output") : 0;
}
