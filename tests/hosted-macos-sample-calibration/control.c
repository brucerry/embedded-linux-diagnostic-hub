#include <stdio.h>
#include <unistd.h>

__attribute__((noinline)) void hubSampleCalibrationMarker(void) {
    for (;;) {
        sleep(1);
    }
}
int main(void) {
    if (puts("control-ready") < 0 || fflush(stdout) != 0) return 1;
    hubSampleCalibrationMarker();
    return 0;
}
