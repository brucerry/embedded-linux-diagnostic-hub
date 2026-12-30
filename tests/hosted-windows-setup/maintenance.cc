#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0a00
#include <windows.h>
#include <tlhelp32.h>

#include <array>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <string>

namespace {
void require(bool ok, const char* reason) {
  if (!ok) throw reason;
}

struct Handle {
  HANDLE value = nullptr;
  ~Handle() { if (value && value != INVALID_HANDLE_VALUE) CloseHandle(value); }
  void close() {
    require(value && value != INVALID_HANDLE_VALUE && CloseHandle(value), "handle-close");
    value = nullptr;
  }
  Handle() = default;
  Handle(const Handle&) = delete;
  Handle& operator=(const Handle&) = delete;
};

bool same(const std::wstring& a, const std::wstring& b) {
  return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL;
}

std::wstring setting(const wchar_t* name) {
  std::array<wchar_t, 512> text{};
  const auto length = GetEnvironmentVariableW(name, text.data(), static_cast<DWORD>(text.size()));
  require(length && length < text.size(), "environment");
  return {text.data(), length};
}

void pin(Handle& file, const std::wstring& image, DWORD sharing = FILE_SHARE_READ) {
  file.value = CreateFileW(image.c_str(), GENERIC_READ, sharing, nullptr,
    OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  require(file.value != INVALID_HANDLE_VALUE, "image-pin");
  BY_HANDLE_FILE_INFORMATION facts{};
  require(GetFileInformationByHandle(file.value, &facts) && facts.nNumberOfLinks == 1 &&
    !(facts.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)), "image-type");
  std::array<wchar_t, 512> final{};
  const auto length = GetFinalPathNameByHandleW(file.value, final.data(), static_cast<DWORD>(final.size()),
    FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
  require(length && length < final.size() && same({final.data(), length}, L"\\\\?\\" + image), "image-path");
}

struct Process {
  Handle file, process, thread;
  DWORD pid = 0;
  FILETIME birth{};
  bool alive() const {
    FILETIME created{}, closed{}, kernel{}, user{};
    require(GetProcessId(process.value) == pid &&
      GetProcessTimes(process.value, &created, &closed, &kernel, &user) &&
      CompareFileTime(&created, &birth) == 0, "process-identity");
    const auto disposition = WaitForSingleObject(process.value, 0);
    require(disposition == WAIT_TIMEOUT || disposition == WAIT_OBJECT_0, "process-wait");
    return disposition == WAIT_TIMEOUT;
  }
  void launch(const std::wstring& executable, const std::wstring& cwd,
      const std::wstring& arguments = {}, bool initial_uninstaller = false) {
    pin(file, executable);
    auto command = L"\"" + executable + L"\"" + arguments;
    STARTUPINFOW startup{};
    startup.cb = static_cast<DWORD>(sizeof(startup));
    PROCESS_INFORMATION created{};
    require(CreateProcessW(executable.c_str(), command.data(), nullptr, nullptr, FALSE, 0,
      nullptr, cwd.c_str(), &startup, &created), "process-create");
    process.value = created.hProcess;
    thread.value = created.hThread;
    pid = created.dwProcessId;
    FILETIME closed{}, kernel{}, user{};
    require(pid && GetProcessTimes(process.value, &birth, &closed, &kernel, &user), "process-birth");
    if (!initial_uninstaller || alive()) check_image(executable);
  }
  void check_image(const std::wstring& executable) const {
    std::array<wchar_t, 512> current{};
    DWORD length = static_cast<DWORD>(current.size());
    require(QueryFullProcessImageNameW(process.value, 0, current.data(), &length) &&
      same({current.data(), length}, executable), "process-image");
  }
  void exit(DWORD expected) const {
    DWORD code = STILL_ACTIVE;
    require(WaitForSingleObject(process.value, 20000) == WAIT_OBJECT_0 && !alive() &&
      GetExitCodeProcess(process.value, &code) && code == expected, "normal-exit");
  }
};

struct Windows {
  DWORD pid;
  bool full = false;
  std::array<HWND, 128> rows{};
  size_t count = 0;
};

BOOL CALLBACK collect(HWND window, LPARAM data) {
  auto& state = *reinterpret_cast<Windows*>(data);
  DWORD pid = 0;
  GetWindowThreadProcessId(window, &pid);
  if (pid == state.pid && IsWindowVisible(window)) {
    if (state.count == state.rows.size()) { state.full = true; return FALSE; }
    state.rows[state.count++] = window;
  }
  return TRUE;
}

std::wstring kind(HWND window) {
  std::array<wchar_t, 64> text{};
  const auto length = GetClassNameW(window, text.data(), static_cast<int>(text.size()));
  return length > 0 ? std::wstring(text.data(), static_cast<size_t>(length)) : L"";
}

constexpr UINT messageFlags = SMTO_BLOCK | SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT;

bool owned(const Process& process, HWND window) {
  DWORD pid = 0;
  return window && GetWindowThreadProcessId(window, &pid) && pid == process.pid && process.alive();
}

std::wstring caption(HWND window) {
  std::array<wchar_t, 512> text{};
  DWORD_PTR length = 0;
  const auto received = SendMessageTimeoutW(window, WM_GETTEXT, text.size(),
    reinterpret_cast<LPARAM>(text.data()), messageFlags, 100, &length);
  return received && length < text.size() - 1 && text[length] == 0
    ? std::wstring(text.data(), length) : L"";
}

HWND take(HWND prior, HWND next) {
  require(!prior || prior == next, "ambiguous-window");
  return next;
}

HWND top(const Process& process, const wchar_t* type, const std::wstring& title, HWND parent = nullptr) {
  require(process.alive(), "unexpected-exit");
  Windows windows{process.pid};
  require(EnumWindows(collect, reinterpret_cast<LPARAM>(&windows)) && !windows.full, "window-census");
  HWND matching = nullptr;
  for (size_t slot = 0; slot < windows.count; ++slot) {
    const auto window = windows.rows[slot];
    if (kind(window) == type && GetWindow(window, GW_OWNER) == parent &&
      (title.empty() || caption(window) == title))
      matching = take(matching, window);
  }
  return matching;
}

struct Control {
  std::wstring type;
  const wchar_t* text = nullptr;
  int id = 0;
};

HWND control(const Process& process, HWND dialog, const Control& expected) {
  if (!dialog) return nullptr;
  require(owned(process, dialog), "dialog-identity");
  Windows windows{process.pid};
  EnumChildWindows(dialog, collect, reinterpret_cast<LPARAM>(&windows));
  require(!windows.full, "control-census");
  HWND matching = nullptr;
  for (size_t slot = 0; slot < windows.count; ++slot) {
    const auto window = windows.rows[slot];
    if (kind(window) != expected.type || (expected.id && GetDlgCtrlID(window) != expected.id)) continue;
    if (expected.text) {
      auto label = caption(window);
      if (expected.type == L"Button" && !label.empty() && label.front() == L'&') label.erase(0, 1);
      if (label != expected.text) continue;
    }
    matching = take(matching, window);
  }
  return matching;
}

template<class Sample>
HWND await_window(const Process& process, unsigned limit, const char* reason, Sample sample) {
  const auto deadline = GetTickCount64() + limit;
  while (GetTickCount64() < deadline && process.alive()) {
    if (const auto window = sample()) return window;
    Sleep(125);
  }
  throw reason;
}

void click(const Process& process, HWND dialog, const Control& expected, unsigned limit = 1500) {
  const auto button = control(process, dialog, expected);
  require(owned(process, button) && IsWindowEnabled(button) &&
    GetAncestor(button, GA_ROOT) == dialog, "button-unconfirmed");
  DWORD_PTR reply = 0;
  require(SendMessageTimeoutW(button, BM_CLICK, 0, 0, messageFlags, limit, &reply), "button-dispatch");
}

void phase(const char* name) {
  std::printf("HUB_WINDOWS_MAINTENANCE %s\n", name);
  std::fflush(stdout);
}

void compare_images(HANDLE original, HANDLE copy) {
  LARGE_INTEGER expected{}, actual{};
  require(GetFileSizeEx(original, &expected) && GetFileSizeEx(copy, &actual) &&
    expected.QuadPart > 0 && expected.QuadPart <= 1073741824 &&
    actual.QuadPart == expected.QuadPart, "uninstaller-copy-size");
  std::array<unsigned char, 65536> first{}, second{};
  auto remaining = expected.QuadPart;
  while (remaining > 0) {
    const auto count = static_cast<DWORD>(remaining < 65536 ? remaining : 65536);
    DWORD read_first = 0, read_second = 0;
    require(ReadFile(original, first.data(), count, &read_first, nullptr) && read_first == count &&
      ReadFile(copy, second.data(), count, &read_second, nullptr) && read_second == count &&
      std::memcmp(first.data(), second.data(), count) == 0, "uninstaller-copy-bytes");
    remaining -= count;
  }
}

struct Child {
  DWORD pid = 0;
  wchar_t letter = 0;
};

Child uninstall_child(DWORD parent) {
  Handle census;
  census.value = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  require(census.value != INVALID_HANDLE_VALUE, "uninstaller-census");
  PROCESSENTRY32W row{};
  row.dwSize = static_cast<DWORD>(sizeof(row));
  require(Process32FirstW(census.value, &row), "uninstaller-census-first");
  Child candidate;
  for (unsigned count = 0;;) {
    require(++count <= 16384, "uninstaller-census-bound");
    if (row.th32ParentProcessID == parent && row.th32ProcessID != parent) {
      const std::wstring name(row.szExeFile);
      if (name.size() == 8 && name.substr(0, 3) == L"Un_" && name[3] >= L'A' &&
        name[3] <= L'Z' && name.substr(4) == L".exe") {
        require(!candidate.pid, "uninstaller-copy-ambiguous");
        candidate = {row.th32ProcessID, name[3]};
      }
    }
    if (!Process32NextW(census.value, &row)) {
      require(GetLastError() == ERROR_NO_MORE_FILES, "uninstaller-census-end");
      return candidate;
    }
  }
}

void run_removal(const std::wstring& root) {
  Process parent;
  const auto original = root + L"\\Uninstall Diagnostic Hub.exe";
  parent.launch(original, root, L" /ROOT=\"" + root + L"\"", true);
  Child candidate;
  const auto deadline = GetTickCount64() + 20000;
  while (GetTickCount64() < deadline) {
    candidate = uninstall_child(parent.pid);
    if (candidate.pid) break;
    Sleep(125);
  }
  require(candidate.pid != 0, "uninstaller-copy-missing");

  Process child;
  child.pid = candidate.pid;
  child.process.value = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, child.pid);
  FILETIME exited{}, kernel{}, user{};
  require(child.process.value && GetProcessTimes(child.process.value, &child.birth, &exited, &kernel, &user) &&
    CompareFileTime(&child.birth, &parent.birth) > 0 && child.alive(), "uninstaller-copy-process");
  const auto copied = setting(L"TEMP") + L"\\~nsu.tmp\\Un_" + candidate.letter + L".exe";
  child.check_image(copied);
  pin(child.file, copied, FILE_SHARE_READ | FILE_SHARE_DELETE);
  compare_images(parent.file.value, child.file.value);
  require(uninstall_child(parent.pid).pid == child.pid && child.alive(), "uninstaller-copy-changed");
  parent.exit(0);
  parent.file.close();
  phase("uninstaller-owned-copy-verified");

  auto wizard = [&] { return top(child, L"#32770", L""); };
  const auto prompt = L"Remove the owned Diagnostic Hub application from " + root +
    L"?\r\n\r\nSettings and reports will be retained. Close that installation first.";
  const auto confirmed = await_window(child, 80000, "remove-confirmation", [&] {
    const auto window = wizard();
    return control(child, window, {L"Static", prompt.c_str()}) && control(child, window, {L"Button", L"Uninstall", 1})
      ? window : nullptr;
  });
  click(child, confirmed, {L"Button", L"Uninstall", 1});
  phase("uninstall-confirmed");
  const auto finish = await_window(child, 90000, "uninstall-finish", [&] {
    const auto window = wizard();
    const auto button = control(child, window, {L"Button", L"Finish", 1});
    return button && IsWindowEnabled(button) ? window : nullptr;
  });
  click(child, finish, {L"Button", L"Finish", 1});
  child.exit(0);
  child.file.close();
  child.process.close();
  phase("uninstall-finish-exit-zero");
}
}  // namespace

int wmain(int argc, wchar_t** argv) {
  try {
    require(argc == 4, "arguments");
    const std::wstring mode = argv[1], run = argv[2], version = argv[3];
    require(!run.empty() && run.size() <= 20 && run[0] != L'0' &&
      run.find_first_not_of(L"0123456789") == std::wstring::npos && version == L"0.6.0", "scope");
    Handle token;
    require(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token.value), "token");
    TOKEN_ELEVATION elevation{};
    DWORD bytes = 0;
    require(GetTokenInformation(token.value, TokenElevation, &elevation, static_cast<DWORD>(sizeof(elevation)), &bytes) &&
      bytes == sizeof(elevation) && !elevation.TokenIsElevated, "standard-user");
    const auto root = setting(L"LOCALAPPDATA") + L"\\HubObservedSetup-" + run;
    require(mode == L"remove", "mode");
    run_removal(root);
    return 0;
  } catch (const char* reason) {
    std::printf("HUB_WINDOWS_MAINTENANCE refused-%s\n", reason);
    return 1;
  } catch (...) {
    std::puts("HUB_WINDOWS_MAINTENANCE refused-exception");
    return 1;
  }
}
