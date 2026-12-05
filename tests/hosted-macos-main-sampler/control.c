#include <CoreFoundation/CoreFoundation.h>
#include <stdio.h>
#include <stdbool.h>

static void tick(CFRunLoopTimerRef timer, void *context) {
    (void)timer;
    (void)context;
}

int main(void) {
    CFRunLoopTimerRef timer = CFRunLoopTimerCreate(NULL, CFAbsoluteTimeGetCurrent() + 1,
                                                  1, 0, 0, tick, NULL);
    if (timer == NULL) return 2;
    CFRunLoopAddTimer(CFRunLoopGetCurrent(), timer, kCFRunLoopDefaultMode);
    puts("ready");
    fflush(stdout);
    (void)CFRunLoopRunInMode(kCFRunLoopDefaultMode, 12, false);
    CFRunLoopTimerInvalidate(timer);
    CFRelease(timer);
    return 0;
}
