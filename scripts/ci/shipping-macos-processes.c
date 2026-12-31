// macOS only. Use a single long-lived, read-only process table sampler. A fresh ps
// child on every worker tick otherwise becomes another descendant of the supervisor.
#include <sys/types.h>
#include <sys/sysctl.h>
#include <sys/proc.h>
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <unistd.h>

static int sample(void) {
    const size_t limit = 32768;
    size_t bytes = limit * sizeof(struct kinfo_proc);
    struct kinfo_proc *table = calloc(limit, sizeof(*table));
    int mib[] = {CTL_KERN, KERN_PROC, KERN_PROC_ALL};
    if (!table || sysctl(mib, 3, table, &bytes, NULL, 0) ||
        !bytes || bytes >= limit * sizeof(*table) || bytes % sizeof(*table)) {
        free(table);
        return 1;
    }
    putchar('[');
    int seen = 0;
    for (size_t i = 0; i < bytes / sizeof(*table); ++i) {
        const struct kinfo_proc *row = &table[i];
        pid_t pid = row->kp_proc.p_pid;
        if (pid <= 0 || row->kp_proc.p_stat == SZOMB) continue;
        struct timeval start = row->kp_proc.p_starttime;
        if (seen++) putchar(',');
        printf("{\"pid\":%d,\"parent\":%d,\"created\":\"%lld.%06d\",\"rssBytes\":",
               (int)pid, (int)row->kp_eproc.e_ppid, (long long)start.tv_sec, (int)start.tv_usec);
        struct proc_taskallinfo info;
        int count = proc_pidinfo(pid, PROC_PIDTASKALLINFO, 0, &info, sizeof(info));
        if (count == (int)sizeof(info) && info.pbsd.pbi_pid == (unsigned)pid &&
            info.pbsd.pbi_start_tvsec == (unsigned long long)start.tv_sec &&
            info.pbsd.pbi_start_tvusec == (unsigned long long)start.tv_usec)
            printf("%llu", (unsigned long long)info.ptinfo.pti_resident_size);
        else
            printf("null"); // Inaccessible or exited since the census. Never substitute zero.
        putchar('}');
    }
    free(table);
    puts("]");
    return !seen || fflush(stdout) || ferror(stdout);
}
int main(void) {
    char line[32];
    while (fgets(line, sizeof(line), stdin)) {
        if (sample()) return 1;
    }
    return ferror(stdin) ? 1 : 0;
}
