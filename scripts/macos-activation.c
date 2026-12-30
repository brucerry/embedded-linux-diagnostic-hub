#define _DARWIN_C_SOURCE 1
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <limits.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>
#include <spawn.h>

/*
 * The lock file is stable. It is never unlinked, including after success.
 * The immutable record is renamed to a retirement name before removing
 * anything. A restarted process can distinguish a partial retirement from
 * a missing or substituted bundle in an uncommitted transaction.
 */
#define APP "Diagnostic Hub.app"
#define STATE ".DiagnosticHub-activation-v1"
#define STAGE_PREFIX ".DiagnosticHub-stage."
#define RECORD_VERSION UINT64_C(1)

static const char *const records[] = {"pending", "retire-old", "retire-new"};
enum phase { PENDING, RETIRE_OLD, RETIRE_NEW };

struct identity {
    uint64_t device;
    uint64_t inode;
};

struct record {
    uint64_t version;
    struct identity directory, stage, extracted, old_app, new_app;
    char leaf[sizeof(STAGE_PREFIX) + 8];
};

static uid_t owner;
static const struct identity absent = {0};
extern char **environ;

static void refuse(const char *reason) {
    fprintf(stderr, "Diagnostic Hub activation: %s. Preserve the app and setup files.\n", reason);
    exit(1);
}

static void check(bool ok, const char *reason) {
    if (!ok) refuse(reason);
}

static bool same(struct identity a, struct identity b) {
    return a.device == b.device && a.inode == b.inode;
}

static struct identity identity(struct stat st) {
    return (struct identity){(uint64_t)st.st_dev, (uint64_t)st.st_ino};
}

static bool decimal(const char *s, const char **end, uint64_t *out) {
    if (*s < '0' || *s > '9') return false;
    errno = 0;
    char *after;
    uintmax_t value = strtoumax(s, &after, 10);
    if (errno != 0 || value > UINT64_MAX) return false;
    *end = after;
    *out = (uint64_t)value;
    return true;
}

static struct identity parse(const char *value) {
    if (strcmp(value, "absent") == 0) return absent;
    struct identity observed;
    const char *end;
    check(decimal(value, &end, &observed.device) && *end == ':' &&
        decimal(end + 1, &end, &observed.inode) && *end == '\0' &&
        observed.inode != 0, "invalid reviewed directory identity");
    return observed;
}

static bool stage_leaf(const char *name) {
    const size_t prefix = sizeof(STAGE_PREFIX) - 1;
    if (strnlen(name, prefix + 9) != prefix + 8 ||
        strncmp(name, STAGE_PREFIX, prefix) != 0) return false;
    for (size_t i = prefix; i < prefix + 8; i++) {
        char ch = name[i];
        if (!(('0' <= ch && ch <= '9') || ('a' <= ch && ch <= 'z') ||
              ('A' <= ch && ch <= 'Z'))) return false;
    }
    return true;
}

static struct stat fd_stat(int fd) {
    struct stat st;
    check(fd >= 0 && fstat(fd, &st) == 0, "could not observe an opened file");
    return st;
}

static bool entry_stat(int dir, const char *name, struct stat *st) {
    if (fstatat(dir, name, st, AT_SYMLINK_NOFOLLOW) == 0) return true;
    check(errno == ENOENT, "could not observe a setup path");
    return false;
}

static struct identity bundle(int dir) {
    struct stat st;
    if (!entry_stat(dir, APP, &st)) return absent;
    check(S_ISDIR(st.st_mode) && st.st_uid == owner &&
        (st.st_mode & 0022) == 0, "unexpected app ownership or type");
    return identity(st);
}

static int open_path(const char *path, struct identity expected) {
    char parts[PATH_MAX];
    const size_t size = strnlen(path, sizeof parts);
    check(size > 1 && size < sizeof parts && path[0] == '/' &&
        path[size - 1] != '/' && !strstr(path, "//"), "invalid installation directory");
    memcpy(parts, path + 1, size);
    int fd = open("/", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    check(fd >= 0, "could not open the filesystem root");
    char *remaining = NULL;
    for (char *name = strtok_r(parts, "/", &remaining); name;
        name = strtok_r(NULL, "/", &remaining)) {
        check(strcmp(name, ".") != 0 && strcmp(name, "..") != 0,
            "invalid installation ancestor");
        int next = openat(fd, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
        check(next >= 0, "installation ancestor is unavailable or linked");
        close(fd);
        fd = next;
    }
    struct stat st = fd_stat(fd);
    check(st.st_uid == owner && (st.st_mode & 0022) == 0 &&
        same(identity(st), expected), "installation directory changed or is shared");
    return fd;
}

static void check_path(const char *path, struct identity expected) {
    close(open_path(path, expected));
}

static int open_owned_dir(int parent, const char *name, struct identity expected, bool optional) {
    struct stat visible;
    if (!entry_stat(parent, name, &visible)) {
        check(optional, "bound activation directory is missing");
        return -1;
    }
    check(S_ISDIR(visible.st_mode) && visible.st_uid == owner &&
        (visible.st_mode & 0022) == 0 && same(identity(visible), expected),
        "bound activation directory changed or is shared");
    int dir = openat(parent, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    check(same(identity(fd_stat(dir)), expected), "opened activation directory changed");
    return dir;
}

static void check_controls(int root, int state, int lock) {
    struct stat visible;
    check(entry_stat(root, STATE, &visible) && same(identity(visible), identity(fd_stat(state))) &&
        entry_stat(state, "lock", &visible) && same(identity(visible), identity(fd_stat(lock))),
        "activation state or lock changed");
}

static int controls(int root, int *lock) {
    check(mkdirat(root, STATE, 0700) == 0 || errno == EEXIST,
        "could not create activation state");
    struct stat st;
    check(entry_stat(root, STATE, &st) && (st.st_mode & 0777) == 0700,
        "activation state is not private");
    int state = open_owned_dir(root, STATE, identity(st), false);
    *lock = openat(state, "lock", O_RDWR | O_CREAT | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC, 0600);
    st = fd_stat(*lock);
    check(S_ISREG(st.st_mode) && (st.st_mode & 0777) == 0600 &&
        st.st_uid == owner && st.st_nlink == 1, "activation lock is not a private file");
    check(flock(*lock, LOCK_EX | LOCK_NB) == 0, "an installer is already activating this app");
    check_controls(root, state, *lock);
    return state;
}

static void sync_dir(int dir) {
    check(fsync(dir) == 0, "could not synchronize activation state");
}

static struct stat private_record(int fd) {
    struct stat st = fd_stat(fd);
    check(S_ISREG(st.st_mode) && (st.st_mode & 0777) == 0600 &&
        st.st_uid == owner && st.st_nlink == 1, "activation record is not a private file");
    return st;
}

static bool valid_record(const struct record *r, struct identity root) {
    return r->version == RECORD_VERSION && stage_leaf(r->leaf) &&
        same(r->directory, root) && r->stage.inode && r->extracted.inode && r->new_app.inode &&
        r->stage.device == root.device && r->extracted.device == root.device &&
        r->new_app.device == root.device &&
        (same(r->old_app, absent) || (r->old_app.inode != 0 && r->old_app.device == root.device)) &&
        !same(r->old_app, r->new_app);
}

static void write_record(int state, const struct record *r) {
    int fd = openat(state, "pending.new", O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0600);
    private_record(fd);
    check(write(fd, r, sizeof *r) == (ssize_t)sizeof *r && fsync(fd) == 0 && close(fd) == 0,
        "could not write activation intent");
    check(renameatx_np(state, "pending.new", state, records[PENDING], RENAME_EXCL) == 0,
        "could not publish activation intent");
    sync_dir(state);
}

static DIR *listing(int fd) {
    int scan = openat(fd, ".", O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    check(scan >= 0, "could not open setup inventory");
    DIR *value = fdopendir(scan);
    check(value != NULL, "could not read setup inventory");
    return value;
}

static struct dirent *next_entry(DIR *dir) {
    for (;;) {
        errno = 0;
        struct dirent *entry = readdir(dir);
        if (!entry) {
            check(errno == 0, "could not enumerate setup inventory");
            return NULL;
        }
        if (strcmp(entry->d_name, ".") && strcmp(entry->d_name, "..")) return entry;
    }
}

static void only_entries(int fd, const char *first, const char *second) {
    DIR *items = listing(fd);
    for (struct dirent *entry; (entry = next_entry(items));)
        check(!strcmp(entry->d_name, first) || (second && !strcmp(entry->d_name, second)),
            "unexpected entries in the private activation stage");
    closedir(items);
}

static void unlink_observed(int parent, const char *name, struct identity expected, int flags) {
    struct stat st;
    check(entry_stat(parent, name, &st) && same(identity(st), expected),
        "setup entry changed before removal");
    check(unlinkat(parent, name, flags) == 0, "could not retire a setup entry");
}

static void retire_tree(int directory, uint64_t device, unsigned depth, unsigned *remaining) {
    check(depth < 128, "setup inventory is too deeply nested");
    DIR *items = listing(directory);
    for (struct dirent *entry; (entry = next_entry(items));) {
        struct stat st;
        check(*remaining != 0, "setup inventory is too large");
        --*remaining;
        check(entry_stat(directory, entry->d_name, &st) && st.st_uid == owner &&
            identity(st).device == device, "setup entry has foreign ownership");
        if (S_ISDIR(st.st_mode)) {
            int child = open_owned_dir(directory, entry->d_name, identity(st), false);
            retire_tree(child, device, depth + 1, remaining);
            close(child);
            unlink_observed(directory, entry->d_name, identity(st), AT_REMOVEDIR);
        } else {
            check(S_ISREG(st.st_mode) || S_ISLNK(st.st_mode), "unexpected app bundle entry type");
            unlink_observed(directory, entry->d_name, identity(st), 0);
        }
    }
    closedir(items);
    sync_dir(directory);
}

static void retire(int root, int state, const struct record *r, enum phase phase) {
    const struct identity active = phase == RETIRE_NEW ? r->new_app : r->old_app;
    const struct identity inactive = phase == RETIRE_NEW ? r->old_app : r->new_app;
    check(same(bundle(root), active), "active app changed before stage retirement");
    int stage = open_owned_dir(root, r->leaf, r->stage, true);
    if (stage >= 0) {
        only_entries(stage, "extracted", "signature");
        int extracted = open_owned_dir(stage, "extracted", r->extracted, true);
        if (extracted >= 0) {
            only_entries(extracted, APP, NULL);
            if (!same(bundle(extracted), absent)) {
                int app = open_owned_dir(extracted, APP, inactive, false);
                unsigned remaining = 50000;
                retire_tree(app, r->directory.device, 0, &remaining);
                close(app);
                unlink_observed(extracted, APP, inactive, AT_REMOVEDIR);
                sync_dir(extracted);
            }
            close(extracted);
            unlink_observed(stage, "extracted", r->extracted, AT_REMOVEDIR);
        }
        struct stat signature;
        if (entry_stat(stage, "signature", &signature)) {
            check(S_ISREG(signature.st_mode) && signature.st_uid == owner && signature.st_nlink == 1,
                "stage integrity output changed");
            unlink_observed(stage, "signature", identity(signature), 0);
        }
        sync_dir(stage);
        close(stage);
        unlink_observed(root, r->leaf, r->stage, AT_REMOVEDIR);
    }
    sync_dir(root);
    check(unlinkat(state, records[phase], 0) == 0, "could not close the activation record");
    sync_dir(state);
}

static enum phase outcome(int root, const struct record *r) {
    int stage = open_owned_dir(root, r->leaf, r->stage, false);
    int extracted = open_owned_dir(stage, "extracted", r->extracted, false);
    only_entries(stage, "extracted", "signature");
    only_entries(extracted, APP, NULL);
    const struct identity active = bundle(root), inactive = bundle(extracted);
    close(extracted);
    close(stage);
    if (same(active, r->old_app) && same(inactive, r->new_app)) return RETIRE_OLD;
    if (same(active, r->new_app) && same(inactive, r->old_app)) return RETIRE_NEW;
    refuse("activation outcome is ambiguous");
    return PENDING;
}

static void begin_retirement(int state, enum phase phase) {
    check(phase != PENDING &&
        renameatx_np(state, records[PENDING], state, records[phase], RENAME_EXCL) == 0,
        "could not record the activation outcome");
    sync_dir(state);
}

static void recover(int root, int state, const struct record *next) {
    int phase = -1;
    struct record prior;
    for (int i = PENDING; i <= RETIRE_NEW; i++) {
        int fd = openat(state, records[i], O_RDONLY | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC);
        if (fd < 0 && errno == ENOENT) continue;
        check(phase < 0 && private_record(fd).st_size == (off_t)sizeof prior &&
            read(fd, &prior, sizeof prior) == (ssize_t)sizeof prior &&
            valid_record(&prior, next->directory) && strcmp(prior.leaf, next->leaf),
            "unexpected or contradictory activation record");
        close(fd);
        phase = i;
    }
    int temp = openat(state, "pending.new", O_RDONLY | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC);
    if (temp >= 0) {
        check(phase < 0, "conflicting activation intents");
        const struct stat st = private_record(temp);
        bool complete = st.st_size == (off_t)sizeof prior &&
            read(temp, &prior, sizeof prior) == (ssize_t)sizeof prior &&
            valid_record(&prior, next->directory) && strcmp(prior.leaf, next->leaf);
        close(temp);
        /* A non-published intent cannot have admitted a rename. */
        if (complete) {
            check(outcome(root, &prior) == RETIRE_OLD &&
                renameatx_np(state, "pending.new", state, records[RETIRE_OLD], RENAME_EXCL) == 0,
                "unpublished activation intent changed");
            phase = RETIRE_OLD;
        } else {
            unlink_observed(state, "pending.new", identity(st), 0);
        }
        sync_dir(state);
    } else check(errno == ENOENT, "could not inspect unfinished activation intent");
    if (phase < 0) return;
    if (phase == PENDING) {
        phase = outcome(root, &prior);
        begin_retirement(state, (enum phase)phase);
    }
    retire(root, state, &prior, (enum phase)phase);
    puts("Recovered an interrupted installation stage.");
}

static bool launch(const char *root_path, char **args, int argc) {
    char application[PATH_MAX];
    int length = snprintf(application, sizeof application, "%s/%s", root_path, APP);
    check(length > 0 && length < (int)sizeof application, "application path is too long");
    char **argv = calloc((size_t)argc + 6, sizeof *argv);
    check(argv != NULL, "could not prepare app launch arguments");
    argv[0] = "open";
    argv[1] = "-n";
    argv[2] = "-a";
    argv[3] = application;
    if (argc > 0) {
        argv[4] = "--args";
        for (int i = 0; i < argc; i++) argv[i + 5] = args[i];
    }
    unsetenv("ELECTRON_RUN_AS_NODE");
    pid_t child;
    int started = posix_spawnp(&child, "open", NULL, NULL, argv, environ);
    free(argv);
    if (started != 0) return false;
    int status;
    pid_t waited;
    do {
        waited = waitpid(child, &status, 0);
    } while (waited < 0 && errno == EINTR);
    check(waited == child, "could not join the app launch request");
    return WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

int main(int argc, char **argv) {
    owner = getuid();
    umask(077);
    check(owner != 0 && owner == geteuid() && argc >= 9 && stage_leaf(argv[3]),
        "invalid activation request or account");
    bool open_app = strcmp(argv[8], "launch") == 0;
    check(open_app || strcmp(argv[8], "no-launch") == 0, "invalid launch option");
    const char *root_path = argv[1];
    struct record request = {0};
    request.version = RECORD_VERSION;
    request.directory = parse(argv[2]);
    memcpy(request.leaf, argv[3], strlen(argv[3]) + 1);
    request.stage = parse(argv[4]);
    request.extracted = parse(argv[5]);
    request.new_app = parse(argv[6]);
    request.old_app = parse(argv[7]);
    check(valid_record(&request, request.directory), "invalid activation identities");
    int root = open_path(root_path, request.directory);
    int lock;
    int state = controls(root, &lock);
    /* The explicit user review is still the admission boundary on restart. */
    check(outcome(root, &request) == RETIRE_OLD, "reviewed app changed before activation");
    recover(root, state, &request);
    int stage = open_owned_dir(root, request.leaf, request.stage, false);
    int extracted = open_owned_dir(stage, "extracted", request.extracted, false);
    check_path(root_path, request.directory);
    check_controls(root, state, lock);
    check(outcome(root, &request) == RETIRE_OLD, "reviewed app changed during recovery");
    sync_dir(root);
    sync_dir(stage);
    sync_dir(extracted);
    write_record(state, &request);
    bool first_install = same(request.old_app, absent);
    check(renameatx_np(extracted, APP, root, APP, first_install ? RENAME_EXCL : RENAME_SWAP) == 0,
        "atomic app activation refused");
    sync_dir(root);
    sync_dir(extracted);
    check_path(root_path, request.directory);
    check(outcome(root, &request) == RETIRE_NEW, "could not observe atomic app activation");
    enum phase phase = RETIRE_NEW;
    if (open_app && !launch(root_path, argv + 9, argc - 9)) {
        check_path(root_path, request.directory);
        check_controls(root, state, lock);
        check(outcome(root, &request) == RETIRE_NEW &&
            renameatx_np(root, APP, extracted, APP, first_install ? RENAME_EXCL : RENAME_SWAP) == 0,
            "could not restore the app after the launch refusal");
        sync_dir(root);
        sync_dir(extracted);
        check(outcome(root, &request) == RETIRE_OLD, "could not observe the restored app");
        phase = RETIRE_OLD;
    }
    close(extracted);
    close(stage);
    check_controls(root, state, lock);
    begin_retirement(state, phase);
    retire(root, state, &request, phase);
    close(lock);
    close(state);
    close(root);
    if (phase == RETIRE_OLD) refuse("launch refused and the prior application state was restored");
    return 0;
}
