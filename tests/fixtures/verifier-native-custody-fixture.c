/* Inert file/process custody fixture. No verifier, credentials, network or signals. */
#define _POSIX_C_SOURCE 200809L
#include <errno.h>
#include <stddef.h>
#include <sys/types.h>
#include <unistd.h>

static int emit(int fd, const char *data, size_t size) {
    while (size) {
        ssize_t n = write(fd, data, size);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return 0;
        size -= (size_t)n;
        data += n;
    }
    return 1;
}

static int control(int fd, int expected) {
    unsigned char byte;
    ssize_t n;
    do {
        n = read(fd, &byte, 1);
    } while (n < 0 && errno == EINTR);
    return expected < 0 ? n == 0 : n == 1 && byte == (unsigned char)expected;
}

int main(int argc, char **argv) {
    (void)argv;
    enum { GRANDCHILD_CONTROL = 3 };
    if (argc != 1 || geteuid() == 0) return 11;
    pid_t grandchild = fork();
    if (grandchild < 0) return 12;
    if (!grandchild) {
        if (close(STDIN_FILENO) != 0 || close(STDOUT_FILENO) != 0) _exit(13);
        if (!emit(STDERR_FILENO, "grandchild-ready\n", sizeof("grandchild-ready\n") - 1) ||
            !control(GRANDCHILD_CONTROL, 'B') || !control(GRANDCHILD_CONTROL, -1) ||
            close(GRANDCHILD_CONTROL) != 0)
            _exit(14);
        if (!emit(STDERR_FILENO, "grandchild-return\n", sizeof("grandchild-return\n") - 1) ||
            close(STDERR_FILENO) != 0)
            _exit(15);
        _exit(0);
    }
    if (close(GRANDCHILD_CONTROL) != 0 ||
        !emit(STDOUT_FILENO, "child-ready\n", sizeof("child-ready\n") - 1) ||
        !control(STDIN_FILENO, 'A') || !control(STDIN_FILENO, -1) || close(STDIN_FILENO) != 0 ||
        !emit(STDOUT_FILENO, "child-return\n", sizeof("child-return\n") - 1) ||
        close(STDOUT_FILENO) != 0 || close(STDERR_FILENO) != 0)
        return 16;
    /* The same still-gated grandchild is adopted and reaped by the observer PID1. */
    return 0;
}
