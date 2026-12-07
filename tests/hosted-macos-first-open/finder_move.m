#import <Foundation/Foundation.h>
#include <CoreServices/CoreServices.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <sys/stat.h>

static int refuse(const char *state) { puts(state); return 1; }
static BOOL safe(NSString *p) {
    if (![p hasPrefix:@"/"] || p.length > 900) return NO;
    NSCharacterSet *ok = [NSCharacterSet characterSetWithCharactersInString:
        @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_./- "];
    return [p rangeOfCharacterFromSet:ok.invertedSet].location == NSNotFound &&
           [p isEqualToString:p.stringByResolvingSymlinksInPath];
}
static BOOL dir(NSString *p, BOOL isPrivate) {
    struct stat s;
    return lstat(p.fileSystemRepresentation, &s) == 0 && S_ISDIR(s.st_mode) &&
           s.st_uid == getuid() && (!isPrivate || (s.st_mode & 0777) == 0700);
}
int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc == 2 && strcmp(argv[1], "--compile-probe") == 0) {
            puts("compiled-not-moved"); return 0;
        }
        if (argc != 3) return refuse("finder-move-scope");
        NSProcessInfo *p = NSProcessInfo.processInfo;
        NSDictionary<NSString *, NSString *> *env = p.environment;
        struct stat console;
        if (getuid() == 0 || ![env[@"GITHUB_ACTIONS"] isEqualToString:@"true"] ||
            ![env[@"RUNNER_ENVIRONMENT"] isEqualToString:@"github-hosted"] ||
            ![env[@"RUNNER_ARCH"] isEqualToString:@"ARM64"] ||
            p.operatingSystemVersion.majorVersion != 27 ||
            stat("/dev/console", &console) != 0 || !S_ISCHR(console.st_mode) ||
            console.st_uid != getuid()) return refuse("finder-move-venue");

        NSString *source = [NSString stringWithUTF8String:argv[1]];
        NSString *dest = [NSString stringWithUTF8String:argv[2]];
        NSString *runner = env[@"RUNNER_TEMP"].stringByResolvingSymlinksInPath;
        NSString *apps = [NSHomeDirectory().stringByResolvingSymlinksInPath stringByAppendingPathComponent:@"Applications"];
        NSString *downloads = source.stringByDeletingLastPathComponent;
        NSString *stage = downloads.stringByDeletingLastPathComponent;
        if (!safe(source) || !safe(dest) || !safe(runner) ||
            ![source.lastPathComponent isEqualToString:@"Diagnostic Hub.app"] ||
            ![downloads.lastPathComponent isEqualToString:@"downloads"] ||
            ![stage.lastPathComponent hasPrefix:@"hub-local-archive-browser-"] ||
            ![stage.stringByDeletingLastPathComponent isEqualToString:runner] ||
            ![dest.stringByDeletingLastPathComponent isEqualToString:apps] ||
            ![dest.lastPathComponent hasPrefix:@"hub-first-open-finder-"] ||
            !dir(source, NO) || !dir(downloads, YES) || !dir(dest, YES))
            return refuse("finder-move-path");
        NSArray<NSString *> *entries = [NSFileManager.defaultManager contentsOfDirectoryAtPath:dest error:NULL];
        if (!entries || entries.count != 0) return refuse("finder-move-target-not-empty");

        const char target[] = "com.apple.finder";
        AEDesc finder = {0};
        if (AECreateDesc(typeApplicationBundleID, target, sizeof target - 1, &finder) != noErr)
            return refuse("finder-target-unavailable");
        OSStatus permission = AEDeterminePermissionToAutomateTarget(&finder, kAECoreSuite, kAEMove, false);
        (void)AEDisposeDesc(&finder);
        if (permission != noErr) return refuse("finder-move-not-preauthorized");

        // Only restricted canonical paths can appear in these two literals.
        NSString *code = [NSString stringWithFormat:
            @"set fromApp to (POSIX file \"%@\") as alias\n"
             "set intoFolder to (POSIX file \"%@\") as alias\n"
             "with timeout of 8 seconds\n"
             "tell application id \"com.apple.finder\" to move fromApp to intoFolder\n"
             "end timeout", source, dest];
        NSDictionary<NSString *, id> *error = nil;
        NSAppleScript *sender = [[NSAppleScript alloc] initWithSource:code];
        if (![sender executeAndReturnError:&error] || error) return refuse("finder-move-event-failed");
        puts("finder-move-returned");
        return 0;
    }
}
