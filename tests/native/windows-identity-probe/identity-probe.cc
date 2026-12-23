// Diagnostic fixture only. No production integration or process control.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
#include <cstdint>
#include <algorithm>
#include <array>
#include <cwchar>
#include <string>
#include <tlhelp32.h>

static int unknown(const char* stage) {
  std::printf("HUBPI1 UNKNOWN %s\n", stage);
  return 2;
}

// This feature is only reachable from the separate observational packaged-worker mode.
struct BusySnapshot {
  std::array<DWORD, 16> ids{};
  size_t count = 0;
};
static constexpr wchar_t busyImage[] = L"Diagnostic Hub.exe";
static bool imageName(const wchar_t* ptr, int length, bool& matches) {
  if (length <= 0) return false;
  const int value = CompareStringOrdinal(ptr, length, busyImage, int(_countof(busyImage) - 1), TRUE);
  matches = value == CSTR_EQUAL;
  return value != 0;
}
static bool busySnapshot(BusySnapshot& result) {
  HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snapshot == INVALID_HANDLE_VALUE) return false;
  PROCESSENTRY32W entry{};
  entry.dwSize = static_cast<DWORD>(sizeof(entry));
  unsigned rows = 0;
  bool more = Process32FirstW(snapshot, &entry) != FALSE, valid = more;
  while (more && valid) {
    if (++rows > 16384) { valid = false; break; }
    const auto end = std::wmemchr(entry.szExeFile, L'\0', _countof(entry.szExeFile));
    bool match = false;
    if (!end || !imageName(entry.szExeFile, int(end - entry.szExeFile), match)) {
      valid = false; break;
    }
    if (match) {
      if (entry.th32ProcessID == 0 || entry.th32ProcessID > 0x7fffffffu ||
          result.count == result.ids.size()) { valid = false; break; }
      result.ids[result.count++] = entry.th32ProcessID;
    }
    more = Process32NextW(snapshot, &entry) != FALSE;
    if (!more && GetLastError() != ERROR_NO_MORE_FILES) valid = false;
  }
  if (!CloseHandle(snapshot)) valid = false;
  auto end = result.ids.begin() + static_cast<std::ptrdiff_t>(result.count);
  std::sort(result.ids.begin(), end);
  return valid && rows > 0 && std::adjacent_find(result.ids.begin(), end) == end;
}
static bool busyRow(HANDLE process, DWORD pid, std::string& result) {
  if (GetProcessId(process) != pid || WaitForSingleObject(process, 0) != WAIT_TIMEOUT)
    return false;
  FILETIME birth{}, end{}, kernel{}, user{};
  SYSTEMTIME utc{};
  std::array<wchar_t, 32768> value{};
  DWORD n = static_cast<DWORD>(value.size());
  if (!GetProcessTimes(process, &birth, &end, &kernel, &user) ||
      !FileTimeToSystemTime(&birth, &utc) || utc.wYear < 1601 || utc.wYear > 9999 ||
      !QueryFullProcessImageNameW(process, 0, value.data(), &n) ||
      n == 0 || n >= value.size()) return false;
  const wchar_t* leaf = value.data();
  for (DWORD i = 0; i < n; ++i) {
    if (!value[i]) return false;
    if (value[i] == L'\\') leaf = value.data() + i + 1;
  }
  bool matches = false;
  if (!imageName(leaf, int(value.data() + n - leaf), matches) || !matches ||
      WaitForSingleObject(process, 0) != WAIT_TIMEOUT) return false;
  const uint64_t ticks = (uint64_t(birth.dwHighDateTime) << 32) | birth.dwLowDateTime;
  if (!ticks) return false;
  char stamp[32]{};
  if (std::snprintf(stamp, sizeof(stamp), "%04u-%02u-%02uT%02u:%02u:%02u.%07luZ",
                    unsigned(utc.wYear), unsigned(utc.wMonth), unsigned(utc.wDay),
                    unsigned(utc.wHour), unsigned(utc.wMinute), unsigned(utc.wSecond),
                    static_cast<unsigned long>(ticks % 10000000u)) != 28)
    return false;
  result = "HUBPI1 LIVE " + std::to_string(pid) + " " + stamp + " ";
  constexpr char hex[] = "0123456789abcdef";
  result.reserve(result.size() + size_t(n)*4 + 1);
  for (DWORD i = 0; i < n; ++i) {
    auto unit = static_cast<uint16_t>(value[i]);
    for (int shift = 12; shift >= 0; shift -= 4) result.push_back(hex[(unit >> shift) & 15]);
  }
  result.push_back('\n');
  return true;
}
static int observeBusy(DWORD self) {
  BusySnapshot before{}, after{};
  std::array<HANDLE, 16> held{};
  const char* failure = nullptr;
  std::string packet = "HUBPB1\n";
  if (!busySnapshot(before)) failure = "BUSY_SNAPSHOT";
  if (!failure && !std::binary_search(before.ids.begin(), before.ids.begin() + static_cast<std::ptrdiff_t>(before.count), self))
    failure = "BUSY_SELF";
  for (size_t i = 0; !failure && i < before.count; ++i) {
    held[i] = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, before.ids[i]);
    if (!held[i]) { failure = "BUSY_OPEN"; break; }
    std::string row;
    if (!busyRow(held[i], before.ids[i], row)) { failure = "BUSY_IDENTITY"; break; }
    if (packet.size() + row.size() > 131200) { failure = "BUSY_BOUND"; break; }
    packet += row;
  }
  if (!failure && (!busySnapshot(after) || before.count != after.count || before.ids != after.ids))
    failure = "BUSY_STABILITY";
  for (size_t i = 0; i < held.size(); ++i) {
    if (!held[i]) continue;
    if (!failure && (GetProcessId(held[i]) != before.ids[i] ||
                     WaitForSingleObject(held[i], 0) != WAIT_TIMEOUT))
      failure = "BUSY_STABILITY";
    if (!CloseHandle(held[i]) && !failure) failure = "BUSY_CLOSE";
  }
  if (failure) return unknown(failure);
  return std::fwrite(packet.data(), 1, packet.size(), stdout) == packet.size() &&
         std::fflush(stdout) == 0 ? 0 : 3;
}

int wmain(int argc, wchar_t** argv) {
  const bool busy = argc == 3 && std::wcscmp(argv[1], L"--observe-busy") == 0;
  if (argc != 2 && !busy) return unknown("INPUT");
  const wchar_t* input = argv[busy ? 2 : 1];
  if (input[0] < L'1' || input[0] > L'9') return unknown("INPUT");
  uint32_t pid = 0;
  for (const wchar_t* p = input; *p; ++p) {
    if (*p < L'0' || *p > L'9') return unknown("INPUT");
    auto digit = uint32_t(*p - L'0');
    if (pid > (0x7fffffffu - digit) / 10u) return unknown("INPUT");
    pid = pid * 10u + digit;
  }
  if (busy) return observeBusy(pid);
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
