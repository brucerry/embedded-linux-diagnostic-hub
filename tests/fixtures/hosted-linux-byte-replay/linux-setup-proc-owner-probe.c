#include <node_api.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/vfs.h>
#include <linux/magic.h>
#include <unistd.h>

static napi_value inspect(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg[1], result, v;
  struct stat st, dir;
  struct statfs s;
  if (napi_get_cb_info(env, info, &argc, arg, NULL, NULL) != napi_ok || argc != 0) {
    napi_throw_type_error(env, NULL, "probe takes no arguments");
    return NULL;
  }
  const int initial = prctl(PR_GET_DUMPABLE, 0UL, 0UL, 0UL, 0UL);
  if (initial < 0 || statfs("/proc/self/stat", &s) != 0 || s.f_type != PROC_SUPER_MAGIC ||
      lstat("/proc/self/stat", &st) != 0 || !S_ISREG(st.st_mode) ||
      lstat("/proc/self/.", &dir) != 0 || !S_ISDIR(dir.st_mode) || dir.st_dev != st.st_dev ||
      initial != prctl(PR_GET_DUMPABLE, 0UL, 0UL, 0UL, 0UL)) {
    napi_throw_error(env, NULL, "fixed self proc witness unavailable");
    return NULL;
  }
  if (napi_create_object(env, &result) != napi_ok) return NULL;
  const char* names[] = {"dumpable", "callerOwnsStat", "rootOwnsStat", "callerOwnsDirectory"};
  const bool values[] = {initial == 1, st.st_uid == geteuid(), st.st_uid == 0, dir.st_uid == geteuid()};
  for (size_t i=0; i<sizeof(values)/sizeof(values[0]); ++i) {
    if (napi_get_boolean(env, values[i], &v) != napi_ok ||
        napi_set_named_property(env, result, names[i], v) != napi_ok) return NULL;
  }
  return result;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  if (napi_create_function(env, "inspect", NAPI_AUTO_LENGTH, inspect, NULL, &fn) != napi_ok ||
      napi_set_named_property(env, exports, "inspect", fn) != napi_ok) return NULL;
  return exports;
}
