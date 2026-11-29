/* Private test reader. Call only for exact fixture-owned processes. */
#define _DARWIN_C_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <sys/types.h>
#include <unistd.h>
#ifdef __APPLE__
#include <libproc.h>

typedef int (*query_fn)(pid_t, const char *, int, ...);

static int identity(pid_t pid, const char *expected, struct proc_bsdinfo *out) {
    char path[PROC_PIDPATHINFO_MAXSIZE] = {0};
    return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, out, sizeof(*out)) == (int)sizeof(*out)
        && out->pbi_pid == (unsigned)pid && out->pbi_uid == getuid()
        && proc_pidpath(pid, path, sizeof(path)) > 0 && strcmp(path, expected) == 0;
}

static int unique_pid(const char *selected, unsigned long earliest, pid_t *result) {
    pid_t list[4096] = {0};
    int n = proc_listpids(PROC_UID_ONLY, (uint32_t)getuid(), list, sizeof(list));
    if (n <= 0 || n >= (int)sizeof(list) || n % (int)sizeof(pid_t)) return -1;
    unsigned count = 0;
    for (int i = 0; i < n / (int)sizeof(pid_t); ++i) {
        if (list[i] <= 1) continue;
        struct proc_bsdinfo anchor = {0};
        if (identity(list[i], selected, &anchor) && anchor.pbi_start_tvsec >= earliest) {
            *result = list[i];
            if (++count > 1) return 2;
        }
    }
    return count;
}

static unsigned long parse_number(const char *x) {
    char *end = NULL;
    if (!x || *x < '0' || *x > '9') return 0;
    errno = 0;
    unsigned long n = strtoul(x, &end, 10);
    return errno || !end || *end != '\0' ? 0 : n;
}

int main(int argc, char **argv) {
    if (argc != 4) return 2;
    const int selection = !strcmp(argv[1], "unique");
    const int absent = !strcmp(argv[1], "absent");
    const unsigned long n = parse_number(argv[1]), after_seconds = parse_number(argv[3]);
    if ((!selection && !absent && (n <= 1 || n > INT_MAX)) || !after_seconds) return 2;
    pid_t pid = (pid_t)n;
    char *selected = realpath(argv[2], NULL);
    if (!selected) return 2;
    if (absent) {
        int count = unique_pid(selected, after_seconds, &pid);
        free(selected);
        return count == 0 ? 0 : 2;
    }
    if (selection && unique_pid(selected, after_seconds, &pid) != 1) { free(selected); return 2; }
    struct proc_bsdinfo before = {0}, after = {0};
    int admissible = identity(pid, selected, &before) && before.pbi_start_tvsec >= after_seconds;
    if (!admissible) { free(selected); return 2; }
    query_fn query = (query_fn)dlsym(RTLD_DEFAULT, "sandbox_check");
    if (!query) {
        void *library = dlopen("/usr/lib/libsandbox.1.dylib", RTLD_LAZY | RTLD_LOCAL);
        if (library) query = (query_fn)dlsym(library, "sandbox_check");
    }
    int answer = query ? query(pid, NULL, 0) : -1;
    admissible = identity(pid, selected, &after) &&
        before.pbi_start_tvsec == after.pbi_start_tvsec &&
        before.pbi_start_tvusec == after.pbi_start_tvusec;
    if (selection) {
        pid_t unique_after = 0;
        admissible = admissible && unique_pid(selected, after_seconds, &unique_after) == 1 && unique_after == pid;
    }
    free(selected);
    if (!admissible || answer != 1) return 2;
    printf("owned_exact_process_seatbelt_observed pid=%lu birth=%llu\n", (unsigned long)pid,
           (unsigned long long)before.pbi_start_tvsec);
    return 0;
}
#else
int main(void) { return 2; }
#endif
