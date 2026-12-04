#if defined(__APPLE__)
#define _DARWIN_C_SOURCE 1
#else
#define _XOPEN_SOURCE 700
#endif
#include <errno.h>
#include <inttypes.h>
#include <limits.h>
#include <stdbool.h>
#include <stdint.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

#ifdef HUB_LIBPROC_TEST_ONLY
#include "fixture_libproc.h"
#elif defined(__APPLE__)
#include <sys/socket.h>
#include <sys/resource.h>
#include <libproc.h>
#include <sys/proc_info.h>
#else
#error This process observer requires the Darwin SDK.
#endif

enum { PID_CAP = 4096, OWN_CAP = 96 };
struct row { int pid; uint64_t birth; char path[PROC_PIDPATHINFO_MAXSIZE]; };
static struct row owned[OWN_CAP];
static int pids[PID_CAP];

static size_t sample(const char *prefix, bool *ambiguous) {
    const int bytes = proc_listpids(PROC_UID_ONLY, getuid(), pids, (int)sizeof(pids));
    if (bytes <= 0 || bytes >= (int)sizeof(pids) || bytes % (int)sizeof(int))
        return SIZE_MAX;
    const size_t prefix_len = strlen(prefix);
    size_t count = 0;
    for (size_t i = 0; i < (size_t)bytes / sizeof(int); ++i) {
        const int pid = pids[i];
        if (pid <= 0) continue;
        struct proc_bsdinfo one = {0};
        struct proc_bsdinfo two = {0};
        char path[PROC_PIDPATHINFO_MAXSIZE] = {0};
        char path2[PROC_PIDPATHINFO_MAXSIZE] = {0};
        const int n1 = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &one, (int)sizeof(one));
        if (n1 != (int)sizeof(one)) {
            if (kill(pid, 0) == 0 || errno != ESRCH) *ambiguous = true;
            continue;
        }
        if (one.pbi_uid != getuid()) continue;
        const int plen = proc_pidpath(pid, path, (uint32_t)sizeof(path));
        if (plen <= 0 || !memchr(path, 0, sizeof(path))) {
            // Do not silently treat an unclassifiable live same-user process as gone.
            if (kill(pid, 0) == 0 || errno != ESRCH) *ambiguous = true;
            continue;
        }
        if (strncmp(path, prefix, prefix_len) != 0) continue;
        const int n2 = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &two, (int)sizeof(two));
        const int plen2 = proc_pidpath(pid, path2, (uint32_t)sizeof(path2));
        if (n2 != (int)sizeof(two) || plen2 <= 0 || !memchr(path2, 0, sizeof(path2)) ||
            strcmp(path, path2) != 0 || one.pbi_pid != (uint32_t)pid ||
            two.pbi_pid != (uint32_t)pid || two.pbi_uid != getuid() ||
            one.pbi_start_tvsec != two.pbi_start_tvsec ||
            one.pbi_start_tvusec != two.pbi_start_tvusec ||
            one.pbi_start_tvsec == 0 || one.pbi_start_tvusec >= 1000000 ||
            one.pbi_start_tvsec > (UINT64_MAX - one.pbi_start_tvusec)/1000000) {
            *ambiguous = true;
            continue;
        }
        for (size_t j = 0; j < count; ++j) {
            if (owned[j].pid == pid) return SIZE_MAX;
        }
        if (count >= OWN_CAP) return SIZE_MAX;
        owned[count].pid = pid;
        owned[count].birth = one.pbi_start_tvsec * 1000000 + one.pbi_start_tvusec;
        memcpy(owned[count].path, path, strlen(path)+1);
        ++count;
    }
    return count;
}

static void quote(const char *s) {
    putchar('"');
    for (const unsigned char *p=(const unsigned char *)s; *p; ++p) {
        if (*p == '"' || *p == '\\') putchar('\\');
        if (*p < 32) printf("\\u%04x", (unsigned)*p);
        else putchar(*p);
    }
    putchar('"');
}

int main(int argc, char **argv) {
    const char *runner = getenv("RUNNER_ENVIRONMENT");
    const char *actions = getenv("GITHUB_ACTIONS");
    char resolved[PATH_MAX], prefix[PATH_MAX];
    if (!runner || strcmp(runner, "github-hosted") || !actions || strcmp(actions, "true")
        || argc != 2 || getuid() == 0 || getuid() != geteuid()
        || !realpath(argv[1], resolved) || strcmp(resolved, argv[1])) return 64;
    const char *base = strrchr(resolved, '/');
    if (!base || strcmp(base, "/Diagnostic Hub.app")) return 64;
    struct stat st = {0};
    if (lstat(resolved,&st) || !S_ISDIR(st.st_mode) || st.st_uid != getuid()) return 64;
    const int n = snprintf(prefix,sizeof(prefix),"%s/Contents/",resolved);
    if (n < 0 || n >= (int)sizeof(prefix)) return 64;
    bool ambiguous = false;
    const size_t count=sample(prefix,&ambiguous);
    if (count == SIZE_MAX) return 65;
    printf("{\"enumerationComplete\":true,\"ambiguousOwnedIdentity\":%s,\"rows\":[", ambiguous?"true":"false");
    for (size_t i=0; i<count; ++i) {
        printf("%s{\"pid\":%d,\"birthUsec\":%" PRIu64 ",\"image\":", i?",":"",owned[i].pid,owned[i].birth);
        quote(owned[i].path);
        putchar('}');
    }
    puts("]}");
    return ferror(stdout) ? 74 : 0;
}
