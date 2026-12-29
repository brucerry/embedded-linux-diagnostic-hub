#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0a00
#include <windows.h>
#include <tlhelp32.h>

#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cwchar>
#include <string>
#include <vector>

namespace {
constexpr wchar_t app_image[] = L"Diagnostic Hub.exe";
constexpr size_t output_limit = 256 * 1024;

bool ordinary_user() {
  HANDLE token = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return false;
  TOKEN_ELEVATION elevation{};
  DWORD bytes = 0;
  const bool valid = GetTokenInformation(token, TokenElevation, &elevation,
                                         static_cast<DWORD>(sizeof(elevation)), &bytes) &&
                     bytes == sizeof(elevation) && !elevation.TokenIsElevated;
  return CloseHandle(token) && valid;
}

bool read_pid(const wchar_t* input, DWORD& pid) {
  if (*input < L'1' || *input > L'9') return false;
  for (; *input; ++input) {
    if (*input < L'0' || *input > L'9') return false;
    const DWORD digit = static_cast<DWORD>(*input - L'0');
    if (pid > (MAXDWORD - digit) / 10) return false;
    pid = pid * 10 + digit;
  }
  return true;
}

bool process_snapshot(std::vector<DWORD>& matching) {
  HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snapshot == INVALID_HANDLE_VALUE) return false;
  PROCESSENTRY32W entry{};
  entry.dwSize = static_cast<DWORD>(sizeof(entry));
  bool valid = Process32FirstW(snapshot, &entry) != FALSE;
  unsigned count = 0;
  for (bool available = valid; available && valid;) {
    if (++count > 16384 || !std::wmemchr(entry.szExeFile, L'\0', _countof(entry.szExeFile))) {
      valid = false;
      break;
    }
    const int comparison = CompareStringOrdinal(entry.szExeFile, -1, app_image, -1, TRUE);
    if (comparison == 0 || (comparison == CSTR_EQUAL &&
                            (!entry.th32ProcessID || matching.size() == 64))) {
      valid = false;
      break;
    }
    if (comparison == CSTR_EQUAL) matching.push_back(entry.th32ProcessID);
    available = Process32NextW(snapshot, &entry) != FALSE;
    if (!available && GetLastError() != ERROR_NO_MORE_FILES) valid = false;
  }
  if (!CloseHandle(snapshot)) valid = false;
  std::sort(matching.begin(), matching.end());
  return valid && std::adjacent_find(matching.begin(), matching.end()) == matching.end();
}

uint64_t file_ticks(const FILETIME& time) {
  return (uint64_t{time.dwHighDateTime} << 32) | time.dwLowDateTime;
}

bool append_hex(std::string& packet, const wchar_t* text, size_t length) {
  constexpr char alphabet[] = "0123456789abcdef";
  if (length > output_limit / 4 || packet.size() + length * 4 + 1 > output_limit)
    return false;
  if (!length) packet.push_back('-');
  for (size_t index = 0; index < length; ++index) {
    if (!text[index]) return false;
    const auto unit = static_cast<uint16_t>(text[index]);
    for (int shift = 12; shift >= 0; shift -= 4)
      packet.push_back(alphabet[(unit >> shift) & 15]);
  }
  return true;
}

bool append_process(std::string& packet, HANDLE process, DWORD pid) {
  FILETIME creation{}, exit{}, kernel{}, user{};
  std::array<wchar_t, 32768> image{};
  DWORD length = static_cast<DWORD>(image.size());
  if (GetProcessId(process) != pid || WaitForSingleObject(process, 0) != WAIT_TIMEOUT ||
      !GetProcessTimes(process, &creation, &exit, &kernel, &user) || !file_ticks(creation) ||
      !QueryFullProcessImageNameW(process, 0, image.data(), &length) ||
      !length || length >= image.size())
    return false;

  const wchar_t* leaf = std::wcsrchr(image.data(), L'\\');
  if (!leaf || CompareStringOrdinal(leaf + 1, -1, app_image, -1, TRUE) != CSTR_EQUAL)
    return false;
  packet += std::to_string(pid) + " " + std::to_string(file_ticks(creation)) + " ";
  if (!append_hex(packet, image.data(), length)) return false;
  packet.push_back('\n');
  return true;
}

bool observe_processes(DWORD caller, std::string& packet) {
  std::vector<DWORD> before, after;
  if (!process_snapshot(before) || !std::binary_search(before.begin(), before.end(), caller))
    return false;

  std::vector<HANDLE> held;
  held.reserve(before.size());
  packet = "HUB-WINDOWS-SETUP-1 PROCESSES\n";
  bool complete = true;
  for (const auto pid : before) {
    const HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, pid);
    if (!process) {
      complete = false;
      break;
    }
    held.push_back(process);
    if (!append_process(packet, process, pid)) {
      complete = false;
      break;
    }
  }
  if (complete && (!process_snapshot(after) || before != after)) complete = false;
  for (size_t index = 0; index < held.size(); ++index) {
    if (complete && (GetProcessId(held[index]) != before[index] ||
                     WaitForSingleObject(held[index], 0) != WAIT_TIMEOUT))
      complete = false;
    if (!CloseHandle(held[index])) complete = false;
  }
  return complete;
}

bool uninstall_id(const wchar_t* value) {
  if (std::wcslen(value) != 36 || value[14] != L'4' || !std::wcschr(L"89ab", value[19]))
    return false;
  for (size_t index = 0; index < 36; ++index) {
    if (index == 8 || index == 13 || index == 18 || index == 23) {
      if (value[index] != L'-') return false;
    } else if (!std::wcschr(L"0123456789abcdef", value[index])) {
      return false;
    }
  }
  return true;
}

bool registry_values(HKEY key, std::string& packet) {
  DWORD count = 0;
  FILETIME before{}, after{};
  if (RegQueryInfoKeyW(key, nullptr, nullptr, nullptr, nullptr, nullptr, nullptr,
                       &count, nullptr, nullptr, nullptr, &before) != ERROR_SUCCESS || count > 64)
    return false;

  packet = "HUB-WINDOWS-SETUP-1 REGISTRY PRESENT\n";
  for (DWORD index = 0; index < count; ++index) {
    std::array<wchar_t, 1024> name{};
    std::array<wchar_t, 4096> data{};
    DWORD name_length = static_cast<DWORD>(name.size());
    DWORD data_size = static_cast<DWORD>(sizeof(data));
    DWORD type = REG_NONE;
    if (RegEnumValueW(key, index, name.data(), &name_length, nullptr, &type,
                      reinterpret_cast<BYTE*>(data.data()), &data_size) != ERROR_SUCCESS ||
        name_length >= name.size() || data_size > sizeof(data))
      return false;

    packet += std::to_string(type) + " ";
    if (!append_hex(packet, name.data(), name_length)) return false;
    packet.push_back(' ');
    if (type == REG_SZ) {
      if (data_size < sizeof(wchar_t) || data_size % sizeof(wchar_t)) return false;
      const size_t text_length = data_size / sizeof(wchar_t) - 1;
      if (data[text_length] || !append_hex(packet, data.data(), text_length)) return false;
    } else {
      packet.push_back('-');
    }
    packet.push_back('\n');
  }
  DWORD final_count = 0;
  return RegQueryInfoKeyW(key, nullptr, nullptr, nullptr, nullptr, nullptr, nullptr,
                          &final_count, nullptr, nullptr, nullptr, &after) == ERROR_SUCCESS &&
         count == final_count && file_ticks(before) == file_ticks(after);
}

bool observe_registry(const wchar_t* id, std::string& packet) {
  if (!uninstall_id(id)) return false;
  HKEY user = nullptr;
  constexpr REGSAM access = KEY_QUERY_VALUE | KEY_WOW64_64KEY;
  if (RegOpenCurrentUser(access, &user) != ERROR_SUCCESS) return false;

  const std::wstring path =
      std::wstring(L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DiagnosticHub-") + id;
  HKEY uninstall = nullptr;
  const auto opened = RegOpenKeyExW(user, path.c_str(), 0, access, &uninstall);
  const bool user_closed = RegCloseKey(user) == ERROR_SUCCESS;
  if (opened == ERROR_FILE_NOT_FOUND && user_closed) {
    packet = "HUB-WINDOWS-SETUP-1 REGISTRY ABSENT\n";
    return true;
  }
  if (opened != ERROR_SUCCESS) return false;
  const bool read = user_closed && registry_values(uninstall, packet);
  return RegCloseKey(uninstall) == ERROR_SUCCESS && read;
}
}  // namespace

int wmain(int argc, wchar_t** argv) {
  if (argc != 3 || !ordinary_user()) return 1;
  std::string packet;
  bool complete = false;
  if (std::wcscmp(argv[1], L"processes") == 0) {
    DWORD caller = 0;
    complete = read_pid(argv[2], caller) && observe_processes(caller, packet);
  } else if (std::wcscmp(argv[1], L"registration") == 0) {
    complete = observe_registry(argv[2], packet);
  }
  if (!complete || packet.size() > output_limit) return 1;
  return std::fwrite(packet.data(), 1, packet.size(), stdout) == packet.size() &&
                 std::fflush(stdout) == 0
             ? 0
             : 1;
}
