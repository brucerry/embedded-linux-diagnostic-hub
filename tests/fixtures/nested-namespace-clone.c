#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

struct task { uid_t uid; gid_t gid; const char *script; };
static unsigned char stack[1024 * 1024] __attribute__((aligned(16)));

static int exact_write(const char *path, const char *s) {
    int fd = open(path, O_WRONLY | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return 0;
    size_t n = strlen(s);
    ssize_t count = write(fd, s, n);
    int closed = close(fd);
    return count == (ssize_t)n && closed == 0;
}
static int child(void *arg) {
    const struct task *task = arg;
    char uid[64], gid[64];
    int nu = snprintf(uid, sizeof uid, "%u %u 1\n", (unsigned)task->uid, (unsigned)task->uid);
    int ng = snprintf(gid, sizeof gid, "%u %u 1\n", (unsigned)task->gid, (unsigned)task->gid);
    if (getpid() != 1 || getppid() != 0 || nu <= 0 || (size_t)nu >= sizeof uid ||
        ng <= 0 || (size_t)ng >= sizeof gid ||
        !exact_write("/proc/self/setgroups", "deny") ||
        !exact_write("/proc/self/uid_map", uid) ||
        !exact_write("/proc/self/gid_map", gid) ||
        getuid() != task->uid || geteuid() != task->uid ||
        getgid() != task->gid || getegid() != task->gid) return 2;
    char *const args[] = {"/usr/bin/python3", "-I", "-B", (char *)task->script, "--inner", NULL};
    execv(args[0], args);
    return 2;
}
int main(int argc, char **argv) {
    uid_t uid = getuid(); gid_t gid = getgid();
    if (argc != 3 || !uid || !gid || uid != geteuid() || gid != getegid() ||
        argv[1][0] != '/' || strlen(argv[1]) >= PATH_MAX) return 2;
    char *end = NULL;
    errno = 0;
    long fd = strtol(argv[2], &end, 10);
    if (errno || !end || *end || fd < 3 || fd > INT_MAX || close((int)fd)) return 2;
    struct task task = {uid, gid, argv[1]};
    pid_t pid = clone(child, stack + sizeof stack,
                      CLONE_NEWUSER | CLONE_NEWPID | CLONE_NEWNET | SIGCHLD, &task);
    if (pid <= 0) return 2;
    /* The outer supervisor owns the only control writer/reader. Never kill. */
    int close_in = close(STDIN_FILENO);
    int close_out = close(STDOUT_FILENO);
    int status = 0;
    pid_t got;
    do { got = waitpid(pid, &status, 0); } while (got < 0 && errno == EINTR);
    return close_in == 0 && close_out == 0 && got == pid &&
           WIFEXITED(status) && WEXITSTATUS(status) == 0 ? 0 : 2;
}
