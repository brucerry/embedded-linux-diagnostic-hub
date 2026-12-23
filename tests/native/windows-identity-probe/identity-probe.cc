// Diagnostic fixture only. No production integration or process control.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
#include <cstdint>
#include <array>
#include <string>

static int unknown(const char* stage) {
  std::printf("HUBPI1 UNKNOWN %s\n", stage);
  return 2;
}

int wmain(int argc, wchar_t** argv) {
  if (argc != 2 || argv[1][0] < L'1' || argv[1][0] > L'9') return unknown("INPUT");
  uint32_t pid = 0;
  for (const wchar_t* p = argv[1]; *p; ++p) {
    if (*p < L'0' || *p > L'9') return unknown("INPUT");
    auto digit = uint32_t(*p - L'0');
    if (pid > (0x7fffffffu - digit) / 10u) return unknown("INPUT");
    pid = pid * 10u + digit;
  }
  const HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, pid);
  if (!process) return unknown("OPEN");
  const char* failure = nullptr;
  bool ended = false;
  FILETIME creation{}, exit{}, kernel{}, user{};
  SYSTEMTIME time{};
  std::array<wchar_t, 32768> image{};
  DWORD length = static_cast<DWORD>(image.size());
  uint64_t ticks = 0;
  if (GetProcessId(process) != pid) {
    failure = "PID";
  } else {
    auto state = WaitForSingleObject(process, 0);
    if (state == WAIT_OBJECT_0) {
      ended = true;
    } else if (state != WAIT_TIMEOUT) {
      failure = "WAIT";
    } else if (!GetProcessTimes(process, &creation, &exit, &kernel, &user)) {
      failure = "TIME";
    } else if (!FileTimeToSystemTime(&creation, &time) || time.wYear < 1601 || time.wYear > 9999) {
      failure = "TIME";
    } else if (!QueryFullProcessImageNameW(process, 0, image.data(), &length) ||
               length == 0 || length >= image.size()) {
      failure = "IMAGE";
    } else {
      ticks = (uint64_t(creation.dwHighDateTime) << 32) | creation.dwLowDateTime;
      if (!ticks) failure = "TIME";
      state = WaitForSingleObject(process, 0);
      if (state == WAIT_OBJECT_0 && !failure) ended = true;
      else if (state != WAIT_TIMEOUT) failure = "WAIT";
    }
  }
  if (!CloseHandle(process)) return unknown("CLOSE");
  if (failure) return unknown(failure);
  if (ended) {
    // A signaled acquired handle proves this instance ended; not a PID-wide
    // absence claim. No failed handle acquisition is labeled absent.
    return std::printf("HUBPI1 ENDED %lu\n", static_cast<unsigned long>(pid)) < 0 ? 3 : 0;
  }
  char date[32]{};
  if (std::snprintf(date, sizeof(date), "%04u-%02u-%02uT%02u:%02u:%02u.%07luZ",
                    unsigned(time.wYear), unsigned(time.wMonth), unsigned(time.wDay),
                    unsigned(time.wHour), unsigned(time.wMinute), unsigned(time.wSecond),
                    static_cast<unsigned long>(ticks % 10000000u)) != 28)
    return unknown("TIME");
  constexpr char hex[] = "0123456789abcdef";
  std::string path;
  path.reserve(size_t(length) * 4);
  for (DWORD n = 0; n < length; ++n) {
    uint16_t unit = static_cast<uint16_t>(image[n]);
    if (!unit) return unknown("IMAGE");
    for (int shift = 12; shift >= 0; shift -= 4) path.push_back(hex[(unit >> shift) & 15]);
  }
  return std::printf("HUBPI1 LIVE %lu %s %s\n",
                     static_cast<unsigned long>(pid), date, path.c_str()) < 0 ? 3 : 0;
}
