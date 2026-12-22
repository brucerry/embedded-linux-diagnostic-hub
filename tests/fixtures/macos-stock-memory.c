#include <errno.h>
#include <inttypes.h>
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/proc_info.h>
#include <sys/resource.h>

static int identity(int pid, const char *expected, struct proc_bsdinfo *info) {
    char image[PROC_PIDPATHINFO_MAXSIZE] = {0};
    if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, info, sizeof(*info)) != (int)sizeof(*info))
        return 0;
    if ((int)info->pbi_pid != pid || info->pbi_start_tvsec == 0 ||
        info->pbi_start_tvusec >= 1000000 || proc_pidpath(pid, image, sizeof(image)) <= 0)
        return 0;
    return strcmp(image, expected) == 0;
}

int main(int argc, char **argv) {
    if (argc != 3 || argv[2][0] != '/' || argv[1][0] < '1' || argv[1][0] > '9')
        return 2;
    char *end = NULL;
    errno = 0;
    const long parsed = strtol(argv[1], &end, 10);
    if (errno || !end || *end || parsed <= 1 || parsed > INT32_MAX)
        return 2;
    const int pid = (int)parsed;
    struct proc_bsdinfo before = {0}, after = {0};
    struct rusage_info_v4 usage = {0};
    if (!identity(pid, argv[2], &before))
        return 3;
    errno = 0;
    const int sampled = proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&usage);
    const int sample_errno = errno;
    if (!identity(pid, argv[2], &after) || before.pbi_start_tvsec != after.pbi_start_tvsec ||
        before.pbi_start_tvusec != after.pbi_start_tvusec)
        return 3;
    if (sampled != 0 && sample_errno != ENOTSUP && sample_errno != ENOSYS)
        return 4;
    printf("{\"pid\":%d,\"startedEpochSeconds\":%" PRIu64 ",\"startedMicroseconds\":%" PRIu64 ",",
           pid, (uint64_t)before.pbi_start_tvsec, (uint64_t)before.pbi_start_tvusec);
    if (sampled != 0) {
        puts("\"residentBytes\":null,\"physicalFootprintBytes\":null}");
    } else {
        printf("\"residentBytes\":%" PRIu64 ",\"physicalFootprintBytes\":%" PRIu64 "}\n",
               (uint64_t)usage.ri_resident_size, (uint64_t)usage.ri_phys_footprint);
    }
    return ferror(stdout) ? 5 : 0;
}
