#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0a00
#include <windows.h>
#include <bcrypt.h>
#include <tlhelp32.h>

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cwchar>
#include <sstream>
#include <string>
#include <vector>

namespace {
void require(bool ok, const char* reason) {
  if (!ok) throw reason;
}

struct Handle {
  HANDLE value = nullptr;
  ~Handle() { if (value && value != INVALID_HANDLE_VALUE) CloseHandle(value); }
  Handle() = default;
  Handle(const Handle&) = delete;
  Handle& operator=(const Handle&) = delete;
};

void close_checked(Handle& handle, const char* reason) {
  // Never retry a close with an unknown outcome or a potentially reused HANDLE value.
  const auto value = handle.value;
  handle.value = nullptr;
  require(value && value != INVALID_HANDLE_VALUE && CloseHandle(value), reason);
}

void create_stream_pipe(Handle& reader, Handle& writer, bool child_reads) {
  SECURITY_ATTRIBUTES security{sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE};
  HANDLE read = nullptr, write = nullptr;
  require(CreatePipe(&read, &write, &security, 65536), "owned-app-pipe-create");
  require(read && write && read != INVALID_HANDLE_VALUE && write != INVALID_HANDLE_VALUE &&
    read != write, "owned-app-pipe-handles");
  reader.value = read;
  writer.value = write;
  require(SetHandleInformation(child_reads ? write : read, HANDLE_FLAG_INHERIT, 0),
    "owned-app-pipe-inheritance");
}

struct AppOutputPipe {
  Handle reader;
  unsigned long bytes = 0;
  bool eof = false;
  bool reader_closed = false;
  void drain() {
    if (!reader.value) return;
    std::array<unsigned char, 4096> buffer{};
    for (size_t attempt = 0; attempt < 16; ++attempt) {
      DWORD available = 0;
      if (!PeekNamedPipe(reader.value, nullptr, 0, nullptr, &available, nullptr)) {
        require(GetLastError() == ERROR_BROKEN_PIPE, "owned-app-pipe-peek");
        eof = true;
        break;
      }
      if (!available) return;
      const auto wanted = (std::min)(available, static_cast<DWORD>(buffer.size()));
      DWORD count = 0;
      if (!ReadFile(reader.value, buffer.data(), wanted, &count, nullptr)) {
        require(GetLastError() == ERROR_BROKEN_PIPE && count == 0, "owned-app-pipe-read");
        eof = true;
        break;
      }
      require(count <= wanted && bytes + count <= 1048576, "owned-app-pipe-bound");
      if (!count) return;
      bytes += count;
    }
    if (eof) {
      close_checked(reader, "owned-app-pipe-close");
      reader_closed = true;
    }
  }
  bool closed() const { return eof && reader_closed; }
};

struct AppStdioLaunch {
  Handle child_stdin, child_stdout, child_stderr;
  std::array<HANDLE, 3> inherited{};
  std::vector<std::max_align_t> attribute_storage;
  LPPROC_THREAD_ATTRIBUTE_LIST attributes = nullptr;
  ~AppStdioLaunch() { if (attributes) DeleteProcThreadAttributeList(attributes); }
  void prepare(STARTUPINFOEXW& startup, AppOutputPipe& out, AppOutputPipe& err) {
    Handle parent_stdin;
    create_stream_pipe(child_stdin, parent_stdin, true);
    create_stream_pipe(out.reader, child_stdout, false);
    create_stream_pipe(err.reader, child_stderr, false);
    close_checked(parent_stdin, "owned-app-stdin-eof");
    inherited = {child_stdin.value, child_stdout.value, child_stderr.value};
    SIZE_T size = 0;
    SetLastError(0);
    require(!InitializeProcThreadAttributeList(nullptr, 1, 0, &size) &&
      GetLastError() == ERROR_INSUFFICIENT_BUFFER && size > 0 && size <= 65536, "owned-app-attribute-size");
    attribute_storage.resize((size + sizeof(std::max_align_t) - 1) / sizeof(std::max_align_t));
    const auto list = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attribute_storage.data());
    require(InitializeProcThreadAttributeList(list, 1, 0, &size), "owned-app-attributes");
    attributes = list;
    require(UpdateProcThreadAttribute(attributes, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
      inherited.data(), sizeof(inherited), nullptr, nullptr), "owned-app-handle-list");
    startup.StartupInfo.cb = sizeof(startup);
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    startup.StartupInfo.hStdInput = child_stdin.value;
    startup.StartupInfo.hStdOutput = child_stdout.value;
    startup.StartupInfo.hStdError = child_stderr.value;
    startup.lpAttributeList = attributes;
  }
  void close_parent_copies() {
    close_checked(child_stdin, "owned-app-stdin-parent-close");
    close_checked(child_stdout, "owned-app-stdout-parent-close");
    close_checked(child_stderr, "owned-app-stderr-parent-close");
  }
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

void pin(Handle& file, const std::wstring& image, DWORD shares = FILE_SHARE_READ) {
  file.value = CreateFileW(image.c_str(), GENERIC_READ, shares, nullptr,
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

enum class JobMode { none, interruption, retirement };

struct Process {
  Handle file, process, thread, job;
  AppOutputPipe standard_output, standard_error;
  bool captured_app_streams = false;
  DWORD pid = 0;
  FILETIME birth{};
  DWORD admitted_job_limits = 0;
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION admitted_job{};
  DWORD job_limits() const {
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    require(job.value && QueryInformationJobObject(job.value, JobObjectExtendedLimitInformation,
      &limits, sizeof(limits), nullptr), "owned-job-limits");
    return limits.BasicLimitInformation.LimitFlags;
  }
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION job_accounting() const {
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION accounting{};
    require(job.value && QueryInformationJobObject(job.value, JobObjectBasicAccountingInformation,
      &accounting, sizeof(accounting), nullptr), "owned-job-accounting");
    return accounting;
  }
  bool alive() const {
    FILETIME created{}, closed{}, kernel{}, user{};
    require(GetProcessId(process.value) == pid &&
      GetProcessTimes(process.value, &created, &closed, &kernel, &user) &&
      CompareFileTime(&created, &birth) == 0, "process-identity");
    const auto disposition = WaitForSingleObject(process.value, 0);
    require(disposition == WAIT_TIMEOUT || disposition == WAIT_OBJECT_0, "process-wait");
    return disposition == WAIT_TIMEOUT;
  }
  void launch(const std::wstring& executable, const std::wstring& cwd, const std::wstring& arguments = {},
      JobMode job_mode = JobMode::none) {
    const bool private_job = job_mode != JobMode::none;
    captured_app_streams = job_mode == JobMode::retirement;
    pin(file, executable);
    if (private_job) {
      job.value = CreateJobObjectW(nullptr, nullptr);
      require(job.value, "owned-job-create");
    }
    if (job_mode == JobMode::retirement) {
      JOBOBJECT_EXTENDED_LIMIT_INFORMATION policy{};
      policy.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
      require(SetInformationJobObject(job.value, JobObjectExtendedLimitInformation,
        &policy, sizeof(policy)), "owned-job-policy");
    }
    auto command = L"\"" + executable + L"\"" + arguments;
    STARTUPINFOEXW startup{};
    startup.StartupInfo.cb = sizeof(STARTUPINFOW);
    AppStdioLaunch streams;
    if (captured_app_streams) streams.prepare(startup, standard_output, standard_error);
    PROCESS_INFORMATION created{};
    DWORD flags = private_job ? CREATE_SUSPENDED : 0;
    if (captured_app_streams) flags |= EXTENDED_STARTUPINFO_PRESENT;
    require(CreateProcessW(executable.c_str(), command.data(), nullptr, nullptr, captured_app_streams,
      flags, nullptr, cwd.c_str(), &startup.StartupInfo, &created), "process-create");
    process.value = created.hProcess;
    thread.value = created.hThread;
    pid = created.dwProcessId;
    try {
      if (captured_app_streams) streams.close_parent_copies();
      FILETIME closed{}, kernel{}, user{};
      require(pid && GetProcessTimes(process.value, &birth, &closed, &kernel, &user), "process-birth");
      std::array<wchar_t, 512> current{};
      DWORD length = static_cast<DWORD>(current.size());
      require(QueryFullProcessImageNameW(process.value, 0, current.data(), &length) &&
        same({current.data(), length}, executable) && alive(), "process-image");
      if (private_job) {
        BOOL in_job = FALSE;
        require(AssignProcessToJobObject(job.value, process.value) &&
          IsProcessInJob(process.value, job.value, &in_job) && in_job, "owned-job-admit");
        if (job_mode == JobMode::retirement) {
          admitted_job_limits = job_limits();
          admitted_job = job_accounting();
          require(admitted_job_limits == JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE &&
            admitted_job.ActiveProcesses == 1 && admitted_job.TotalProcesses == 1 &&
            admitted_job.TotalTerminatedProcesses == 0, "owned-job-pre-resume");
        }
        require(ResumeThread(thread.value) == 1, "owned-job-resume");
      }
    } catch (...) {
      if (job_mode == JobMode::retirement) {
        // Admission failed. Retire only the newly created suspended child; no
        // failure cleanup can produce a normal-retirement component record.
        (void)TerminateProcess(process.value, ERROR_PROCESS_ABORTED);
        (void)WaitForSingleObject(process.value, 5000);
      }
      throw;
    }
  }
  void drain_app_streams() {
    standard_output.drain();
    standard_error.drain();
  }
  void exit(DWORD expected) {
    DWORD wait = WAIT_TIMEOUT;
    if (captured_app_streams) {
      const auto until = GetTickCount64() + 20000;
      do {
        drain_app_streams();
        wait = WaitForSingleObject(process.value, 50);
      } while (wait == WAIT_TIMEOUT && GetTickCount64() < until);
    } else wait = WaitForSingleObject(process.value, 20000);
    DWORD code = STILL_ACTIVE;
    require(wait == WAIT_OBJECT_0 && !alive() &&
      GetExitCodeProcess(process.value, &code) && code == expected, "normal-exit");
  }
};

bool ascii_hex(const std::string& value, size_t size) {
  return value.size() == size && value.find_first_not_of("0123456789abcdef") == std::string::npos;
}

std::wstring from_utf8(const std::string& value) {
  const auto size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(),
    static_cast<int>(value.size()), nullptr, 0);
  require(size > 0 && size < 512, "interrupt-path-encoding");
  std::wstring result(static_cast<size_t>(size), L'\0');
  require(MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), static_cast<int>(value.size()),
    result.data(), size) == size, "interrupt-path-encoding");
  return result;
}

std::string stable_checkpoint(const std::wstring& pathname) {
  Handle file;
  constexpr DWORD shares = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;
  pin(file, pathname, shares); // Do not delay any writer's ordinary publication or retirement.
  BY_HANDLE_FILE_INFORMATION before{}, after{}, current{};
  require(GetFileInformationByHandle(file.value, &before), "interrupt-checkpoint-identity");
  LARGE_INTEGER size{};
  require(GetFileSizeEx(file.value, &size) && size.QuadPart > 0 && size.QuadPart <= 16384,
    "interrupt-checkpoint-size");
  std::string result(static_cast<size_t>(size.QuadPart), '\0');
  DWORD count = 0;
  require(ReadFile(file.value, result.data(), static_cast<DWORD>(result.size()), &count, nullptr) &&
    count == result.size(), "interrupt-checkpoint-read");
  Handle named;
  pin(named, pathname, shares);
  auto identical = [&before](const BY_HANDLE_FILE_INFORMATION& row) {
    return row.dwVolumeSerialNumber == before.dwVolumeSerialNumber && row.nFileIndexHigh == before.nFileIndexHigh &&
      row.nFileIndexLow == before.nFileIndexLow && row.nFileSizeHigh == before.nFileSizeHigh &&
      row.nFileSizeLow == before.nFileSizeLow && row.nNumberOfLinks == before.nNumberOfLinks &&
      CompareFileTime(&row.ftLastWriteTime, &before.ftLastWriteTime) == 0;
  };
  require(GetFileInformationByHandle(file.value,&after) && GetFileInformationByHandle(named.value,&current) &&
    identical(after) && identical(current), "interrupt-checkpoint-identity");
  return result;
}

std::string sha256(const std::string& data) {
  BCRYPT_ALG_HANDLE provider = nullptr;
  require(BCryptOpenAlgorithmProvider(&provider, BCRYPT_SHA256_ALGORITHM, nullptr, 0) == 0,
    "interrupt-hash-provider");
  std::array<unsigned char, 32> digest{};
  const auto status = BCryptHash(provider, nullptr, 0,
    reinterpret_cast<PUCHAR>(const_cast<char*>(data.data())), static_cast<ULONG>(data.size()),
    digest.data(), static_cast<ULONG>(digest.size()));
  const auto closed = BCryptCloseAlgorithmProvider(provider, 0);
  require(status == 0 && closed == 0, "interrupt-checkpoint-hash");
  std::string result;
  static constexpr char alphabet[] = "0123456789abcdef";
  for (auto byte : digest) { result += alphabet[byte >> 4]; result += alphabet[byte & 15]; }
  return result;
}

bool exactly_parented(DWORD worker, DWORD parent) {
  Handle snapshot;
  snapshot.value = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  require(snapshot.value != INVALID_HANDLE_VALUE, "interrupt-process-census");
  PROCESSENTRY32W row{};
  row.dwSize = sizeof(row);
  require(Process32FirstW(snapshot.value, &row), "interrupt-process-census");
  do {
    if (row.th32ProcessID == worker) return row.th32ParentProcessID == parent;
  } while (Process32NextW(snapshot.value, &row));
  return false;
}

void interrupt_at_checkpoint(Process& owner, const std::wstring& root) {
  // The parent Node diagnostic sends one private grant after reading the durable checkpoint.
  std::array<char, 1024> line{};
  require(std::fgets(line.data(), static_cast<int>(line.size()), stdin), "interrupt-grant-incomplete");
  const std::string request(line.data());
  require(!request.empty() && request.back() == '\n', "interrupt-grant-incomplete");
  std::istringstream grant(request);
  unsigned long pid = 0;
  unsigned long long birth_micros = 0;
  std::string key, checkpoint_hash, owner_hash, executable;
  require(bool(grant >> pid >> birth_micros >> key >> checkpoint_hash >> owner_hash), "interrupt-grant-invalid");
  std::getline(grant >> std::ws, executable);
  require(pid && pid != owner.pid && birth_micros && ascii_hex(key, 20) &&
    ascii_hex(checkpoint_hash, 64) && ascii_hex(owner_hash, 64), "interrupt-grant-invalid");
  const auto worker_image = from_utf8(executable);
  const auto temp = setting(L"TEMP");
  const auto suffix = L"\\payload\\Diagnostic Hub.exe";
  require(worker_image.size() > temp.size() + std::wcslen(suffix) &&
    same(worker_image.substr(0, temp.size() + 1), temp + L"\\") &&
    same(worker_image.substr(worker_image.size() - std::wcslen(suffix)), suffix), "interrupt-worker-path");
  const auto scope = worker_image.substr(temp.size() + 1,
    worker_image.size() - temp.size() - 1 - std::wcslen(suffix));
  require(scope.size() > 6 && same(scope.substr(0, 2), L"ns") && same(scope.substr(scope.size()-4), L".tmp") &&
    scope.find_first_not_of(L"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.") == std::wstring::npos,
    "interrupt-worker-namespace");
  require(owner.alive() && exactly_parented(pid, owner.pid), "interrupt-worker-parent");
  Handle worker, worker_file;
  worker.value = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  require(worker.value, "interrupt-worker-open");
  pin(worker_file, worker_image);
  auto live_worker = [&] {
    std::array<wchar_t, 512> image{};
    DWORD count = static_cast<DWORD>(image.size());
    BOOL member = FALSE;
    FILETIME birth{}, exit{}, kernel{}, user{};
    require(owner.alive() && GetProcessId(worker.value) == pid && exactly_parented(pid, owner.pid) &&
      IsProcessInJob(worker.value, owner.job.value, &member) && member &&
      GetProcessTimes(worker.value, &birth, &exit, &kernel, &user) &&
      QueryFullProcessImageNameW(worker.value, 0, image.data(), &count) &&
      same({image.data(), count}, worker_image) && WaitForSingleObject(worker.value, 0) == WAIT_TIMEOUT,
      "interrupt-worker-identity");
    const auto ticks = (uint64_t(birth.dwHighDateTime) << 32) | birth.dwLowDateTime;
    constexpr uint64_t unix_epoch_ticks = 116444736000000000ULL;
    require(ticks > unix_epoch_ticks && (ticks - unix_epoch_ticks) / 10 == birth_micros,
      "interrupt-worker-birth");
  };
  const auto work = root.substr(0, root.rfind(L'\\') + 1) + L".DiagnosticHub-maintenance-" +
    std::wstring(key.begin(), key.end());
  live_worker();
  const auto journal = stable_checkpoint(work + L"\\journal.json");
  const auto lock = stable_checkpoint(work + L"\\lock.json");
  require(journal.find("\"phase\": \"copying\"") != std::string::npos &&
    sha256(journal) == checkpoint_hash && sha256(lock) == owner_hash,
    "interrupt-checkpoint-changed");
  live_worker();
  constexpr DWORD cut_exit = 87;
  require(TerminateJobObject(owner.job.value, cut_exit), "interrupt-owned-job-cut");
  owner.exit(cut_exit);
  DWORD worker_exit = STILL_ACTIVE;
  require(WaitForSingleObject(worker.value, 5000) == WAIT_OBJECT_0 &&
    GetExitCodeProcess(worker.value, &worker_exit) && worker_exit == cut_exit, "interrupt-worker-exit");
  const auto until = GetTickCount64() + 5000;
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION accounting{};
  do {
    require(QueryInformationJobObject(owner.job.value, JobObjectBasicAccountingInformation,
      &accounting, sizeof(accounting), nullptr), "interrupt-job-accounting");
    if (!accounting.ActiveProcesses) break;
    Sleep(15);
  } while (GetTickCount64() < until);
  require(!accounting.ActiveProcesses, "interrupt-job-not-retired");
}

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

constexpr wchar_t busy_body[] = L"Close this installation before setup; no process will be terminated.";

void acknowledge_busy(const Process& process, HWND wizard, HWND dialog) {
  require(owned(process,wizard) && owned(process,dialog) && GetWindow(dialog,GW_OWNER)==wizard &&
    kind(dialog)==L"#32770" && control(process,dialog,{L"Static",busy_body}), "busy-modal-identity");
  const auto button=control(process,dialog,{L"Button",L"OK"});
  require(owned(process,button) && IsWindowEnabled(button) && GetAncestor(button,GA_ROOT)==dialog,
    "busy-button-identity");
  DWORD pid=0;
  const auto thread=GetWindowThreadProcessId(button,&pid);
  SetLastError(0);
  const auto id=GetDlgCtrlID(button);
  require(thread && pid==process.pid && id>=-1 && id<=65535 && (id || GetLastError()==0), "busy-button-validation");
  DWORD current_pid=0;
  require(owned(process,dialog) && GetWindow(dialog,GW_OWNER)==wizard && control(process,dialog,{L"Static",busy_body}) &&
    control(process,dialog,{L"Button",L"OK"})==button && GetWindowThreadProcessId(button,&current_pid)==thread &&
    current_pid==pid && GetDlgCtrlID(button)==id && GetAncestor(button,GA_ROOT)==dialog && IsWindowEnabled(button),
    "busy-button-changed");
  std::printf("HUB_WINDOWS_BUSY_CONTROL id=%d owner=verified thread=verified\n", id);
  std::fflush(stdout);
  DWORD_PTR result=0;
  require(SendMessageTimeoutW(button,BM_CLICK,0,0,SMTO_BLOCK|SMTO_ABORTIFHUNG,1500,&result), "busy-modal-ack");
  (void)await_window(process,5000,"busy-modal-retire",[&] {
    return owned(process,wizard) && (!owned(process,dialog) || !IsWindowVisible(dialog)) ? wizard : nullptr;
  });
}

bool stable_busy_wizard(const Process& process, HWND wizard, DWORD thread) {
  DWORD pid=0;
  return owned(process,wizard) && GetWindowThreadProcessId(wizard,&pid)==thread && pid==process.pid &&
    GetAncestor(wizard,GA_ROOT)==wizard && !GetWindow(wizard,GW_OWNER) && IsWindowVisible(wizard) &&
    kind(wizard)==L"#32770";
}

void phase(const char* name);

HWND visible_owned_modal(const Process& process, HWND wizard) {
  Windows windows{process.pid};
  require(EnumWindows(collect,reinterpret_cast<LPARAM>(&windows)) && !windows.full,"window-census");
  HWND matching=nullptr;
  for (size_t i=0;i<windows.count;++i) {
    const auto window=windows.rows[i];
    if (window==wizard || !owned(process,window)) continue;
    require(GetWindow(window,GW_OWNER)==wizard && kind(window)==L"#32770","busy-wizard-unexpected-window");
    matching=take(matching,window);
  }
  return matching;
}

void dispatch_known_button(const Process& process, HWND dialog, HWND button, const wchar_t* name) {
  DWORD pid=0;
  const auto thread=GetWindowThreadProcessId(button,&pid);
  SetLastError(0);
  const auto id=GetDlgCtrlID(button);
  require(thread && pid==process.pid && id>=-1 && id<=65535 && (id || GetLastError()==0) &&
    owned(process,dialog) && GetAncestor(button,GA_ROOT)==dialog && IsWindowVisible(button) && IsWindowEnabled(button),
    "busy-close-control-identity");
  DWORD current_pid=0;
  require(control(process,dialog,{L"Button",name})==button && GetWindowThreadProcessId(button,&current_pid)==thread &&
    current_pid==pid && GetDlgCtrlID(button)==id && GetAncestor(button,GA_ROOT)==dialog && IsWindowEnabled(button),
    "busy-close-control-changed");
  require(PostMessageW(button,BM_CLICK,0,0),"busy-close-control-dispatch");
}

void close_busy_wizard(const Process& process, HWND wizard, DWORD thread, const std::wstring& version) {
  auto stable=[&] { return stable_busy_wizard(process,wizard,thread); };
  (void)await_window(process,8000,"busy-wizard-close",[&] {
    return stable() && IsWindowEnabled(wizard) && !visible_owned_modal(process,wizard) ? wizard : nullptr;
  });
  HWND selected=nullptr;
  const wchar_t* name=nullptr;
  for (const auto* label : {L"Close", L"Cancel"}) {
    const auto button=control(process,wizard,{L"Button",label});
    if (button && IsWindowEnabled(button)) {
      selected=take(selected,button);
      name=label;
    }
  }
  require(stable() && IsWindowEnabled(wizard) && !visible_owned_modal(process,wizard),"busy-wizard-close-changed");
  if (selected) {
    dispatch_known_button(process,wizard,selected,name);
    phase(std::wcscmp(name,L"Close")==0 ? "busy-wizard-close-control" : "busy-wizard-cancel-control");
  } else {
    const auto menu=GetSystemMenu(wizard,FALSE);
    const auto state=menu ? GetMenuState(menu,SC_CLOSE,MF_BYCOMMAND) : static_cast<UINT>(-1);
    require((GetWindowLongPtrW(wizard,GWL_STYLE)&WS_SYSMENU) && state!=static_cast<UINT>(-1) &&
      !(state&(MF_DISABLED|MF_GRAYED)) && PostMessageW(wizard,WM_CLOSE,0,0),"busy-wizard-close-unavailable");
    phase("busy-wizard-window-close");
  }

  const auto confirm=L"Are you sure you want to quit Diagnostic Hub "+version+L" Setup?";
  HWND confirmed_modal=nullptr;
  const auto deadline=GetTickCount64()+12000;
  while (GetTickCount64()<deadline && process.alive()) {
    if (stable()) {
      const auto modal=visible_owned_modal(process,wizard);
      require(!modal || !confirmed_modal || modal==confirmed_modal,"busy-wizard-unexpected-confirmation");
      if (modal && !confirmed_modal) {
        require(control(process,modal,{L"Static",confirm.c_str()}),"busy-wizard-unexpected-confirmation");
        const auto yes=control(process,modal,{L"Button",L"Yes"});
        const auto no=control(process,modal,{L"Button",L"No"});
        require(yes && no && yes!=no && IsWindowEnabled(yes) && IsWindowEnabled(no) &&
          GetWindow(modal,GW_OWNER)==wizard && stable(),"busy-wizard-confirmation-controls");
        dispatch_known_button(process,modal,yes,L"Yes");
        confirmed_modal=modal;
        phase("busy-wizard-confirmed-close");
      }
    }
    Sleep(125);
  }
  DWORD code=STILL_ACTIVE;
  require(!process.alive() && GetExitCodeProcess(process.process.value,&code) && (code==1 || code==2),
    "busy-wizard-normal-exit");
  std::printf("HUB_WINDOWS_BUSY_WIZARD_EXIT code=%lu\n",static_cast<unsigned long>(code));
  std::fflush(stdout);
}

// Only the located wizard's one bounded Repair choice may be selected.
void choose_maintenance(const Process& process, HWND wizard, const wchar_t* label) {
  const auto combo = control(process, wizard, {L"ComboBox"});
  require(owned(process, combo) && IsWindowEnabled(combo), "repair-choice");
  auto send = [combo](UINT message, WPARAM w = 0, LPARAM l = 0) {
    DWORD_PTR result = 0;
    require(SendMessageTimeoutW(combo, message, w, l, messageFlags, 250, &result), "repair-choice-message");
    return result;
  };
  const auto length = send(CB_GETCOUNT);
  require(length && length <= 8, "repair-choice-count");
  auto choice = length;
  for (DWORD_PTR index = 0; index < length; ++index) {
    std::array<wchar_t, 128> text{};
    const auto count = send(CB_GETLBTEXTLEN, index);
    require(count && count < text.size() - 1 &&
      send(CB_GETLBTEXT, index, reinterpret_cast<LPARAM>(text.data())) == count, "repair-choice-text");
    if (std::wstring(text.data(), count) == label) {
      require(choice == length, "repair-choice-ambiguous");
      choice = index;
    }
  }
  require(choice < length && send(CB_SETCURSEL, choice) == choice &&
    send(CB_GETCURSEL) == choice && owned(process, combo), "repair-choice-unconfirmed");
}

void phase(const char* name) {
  std::printf("HUB_WINDOWS_MAINTENANCE %s\n", name);
  std::fflush(stdout);
}

void busy_modal_sample(const Process& process, unsigned sample) {
  if (!process.alive()) {
    std::printf("HUB_WINDOWS_BUSY_MODAL sample=%u process=exited windows=0 dialogs=0 owned=no primary=none body=none button=none\n", sample);
    return;
  }
  Windows windows{process.pid};
  require(EnumWindows(collect, reinterpret_cast<LPARAM>(&windows)) && !windows.full, "window-census");
  unsigned dialogs = 0;
  bool linked = false;
  const char* primary = "none";
  unsigned body = 0, button = 0;
  for (size_t slot = 0; slot < windows.count; ++slot) {
    const auto dialog = windows.rows[slot];
    if (kind(dialog) != L"#32770") continue;
    ++dialogs;
    const auto owner = GetWindow(dialog, GW_OWNER);
    linked = linked || owned(process, owner);
    if (!owner && caption(dialog) == L"Diagnostic Hub Setup 0.6.0")
      primary = IsWindowEnabled(dialog) ? "enabled" : "disabled";
    Windows controls{process.pid};
    EnumChildWindows(dialog, collect, reinterpret_cast<LPARAM>(&controls));
    require(!controls.full, "control-census");
    for (size_t index = 0; index < controls.count; ++index) {
      const auto control = controls.rows[index];
      const auto type = kind(control);
      const auto text = caption(control);
      if (type == L"Static" && !text.empty()) {
        if (body < 1) body = 1;
        if (text.find(L"Close this installation before setup") != std::wstring::npos && body < 2) body = 2;
        if (text == L"Close this installation before setup; no process will be terminated.") body = 3;
      }
      if (type == L"Button" && (text == L"OK" || text == L"&OK")) {
        if (button < 1) button = 1;
        if (GetDlgCtrlID(control) == IDOK) button = 2;
      }
    }
  }
  const std::array<const char*,4> bodies{{"none","other","partial","exact"}};
  const std::array<const char*,3> buttons{{"none","caption","id-ok"}};
  std::printf("HUB_WINDOWS_BUSY_MODAL sample=%u process=live windows=%u dialogs=%u owned=%s primary=%s body=%s button=%s\n",
    sample, static_cast<unsigned>(windows.count), dialogs, linked ? "yes" : "no", primary, bodies[body], buttons[button]);
  std::fflush(stdout);
}

HWND launch_app(Process& app, const std::wstring& root, JobMode job_mode = JobMode::none) {
  app.launch(root + L"\\Diagnostic Hub.exe", root, {}, job_mode);
  const auto window = await_window(app, 40000, "app-window", [&] {
    app.drain_app_streams();
    return top(app, L"Chrome_WidgetWin_1", L"Diagnostic Hub \u00b7 Embedded Linux");
  });
  phase("public-window-observed");
  return window;
}

void close_app(Process& app, HWND window) {
  require(owned(app, window) && IsWindowVisible(window) &&
    caption(window) == L"Diagnostic Hub \u00b7 Embedded Linux" && PostMessageW(window, WM_CLOSE, 0, 0), "app-close");
  app.exit(0);
  phase("public-exit-zero");
}

void run_app_job_retirement(const std::wstring& root) {
  Process app;
  const auto window = launch_app(app, root, JobMode::retirement);
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION live{};
  const auto ready_until = GetTickCount64() + 5000;
  do {
    require(app.alive(), "owned-job-app-ended");
    app.drain_app_streams();
    live = app.job_accounting();
    if (live.ActiveProcesses >= 2) break;
    Sleep(50);
  } while (GetTickCount64() < ready_until);
  require(live.ActiveProcesses >= 2 && live.ActiveProcesses <= live.TotalProcesses &&
    live.TotalTerminatedProcesses == 0, "owned-job-descendant-unobserved");
  close_app(app, window);
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION retired{};
  const auto close_until = GetTickCount64() + 10000;
  do {
    app.drain_app_streams();
    retired = app.job_accounting();
    if (retired.ActiveProcesses == 0 && app.standard_output.closed() && app.standard_error.closed()) break;
    Sleep(50);
  } while (GetTickCount64() < close_until);
  const auto final_limits = app.job_limits();
  require(retired.ActiveProcesses == 0 && retired.TotalProcesses >= live.TotalProcesses &&
    retired.TotalTerminatedProcesses == 0 && final_limits == app.admitted_job_limits,
    "owned-job-normal-retirement");
  require(app.standard_output.closed() && app.standard_error.closed(), "owned-app-stream-closure");
  const auto birth = (uint64_t(app.birth.dwHighDateTime) << 32) | app.birth.dwLowDateTime;
  std::printf("HUB_WINDOWS_APP_JOB {\"pid\":%lu,\"creationTime100ns\":\"%llu\","
    "\"limitsBeforeResume\":%lu,\"admittedActive\":%lu,\"admittedTotal\":%lu,"
    "\"liveActive\":%lu,\"liveTotal\":%lu,\"limitsAfterClose\":%lu,"
    "\"retiredActive\":%lu,\"retiredTotal\":%lu,\"retiredLimitTerminations\":%lu,\"rootExit\":0}\n",
    static_cast<unsigned long>(app.pid), static_cast<unsigned long long>(birth),
    static_cast<unsigned long>(app.admitted_job_limits), static_cast<unsigned long>(app.admitted_job.ActiveProcesses),
    static_cast<unsigned long>(app.admitted_job.TotalProcesses), static_cast<unsigned long>(live.ActiveProcesses),
    static_cast<unsigned long>(live.TotalProcesses), static_cast<unsigned long>(final_limits),
    static_cast<unsigned long>(retired.ActiveProcesses), static_cast<unsigned long>(retired.TotalProcesses),
    static_cast<unsigned long>(retired.TotalTerminatedProcesses));
  std::printf("HUB_WINDOWS_APP_STREAMS {\"stdout\":{\"bytes\":%lu,\"eof\":true,\"readerClosed\":true},"
    "\"stderr\":{\"bytes\":%lu,\"eof\":true,\"readerClosed\":true}}\n",
    app.standard_output.bytes, app.standard_error.bytes);
  std::fflush(stdout);
}

void sample_recovery(const Process& process, HWND review, DWORD wizard_thread,
    const std::wstring& initial_title, const char* sample, ULONGLONG started) {
  const char* state = "unknown";
  const char* wizard = "unknown";
  const char* modal = "unknown";
  const char* title = "unknown";
  const char* button = "unknown";
  const char* enabled = "unknown";
  const char* progress = "unknown";
  const char* completed = "unknown";
  std::string finish_id = "unknown";
  try {
    if (!process.alive()) {
      DWORD exit_code = STILL_ACTIVE;
      if (GetExitCodeProcess(process.process.value, &exit_code))
        state = exit_code == 0 ? "exit-zero" : "exit-nonzero";
      wizard = modal = "absent";
    } else {
      state = "live";
      if (stable_busy_wizard(process, review, wizard_thread)) {
        wizard = IsWindowEnabled(review) ? "enabled" : "disabled";
        const auto observed_title = caption(review);
        title = observed_title.empty() ? "unread" : observed_title == initial_title ? "initial" : "other";
        const auto dialog = visible_owned_modal(process, review);
        if (!dialog) modal = "absent";
        else {
          const auto ok = control(process, dialog, {L"Button", L"OK"});
          modal = ok && IsWindowEnabled(ok) ? "ok" : "other";
        }
        const auto primary = control(process, review, {L"Button", nullptr, 1});
        if (!primary) button = "absent";
        else {
          auto label = caption(primary);
          if (!label.empty() && label.front() == L'&') label.erase(0, 1);
          button = label == L"Finish" ? "finish" : label == L"Close" ? "close" :
            label == L"Recover" ? "recover" : label == L"Next >" ? "next" :
            label.empty() ? "unread" : "other";
          enabled = IsWindowEnabled(primary) ? "yes" : "no";
        }
        const auto finish = control(process, review, {L"Button", L"Finish"});
        if (!finish) finish_id = "absent";
        else {
          SetLastError(0);
          const auto id = GetDlgCtrlID(finish);
          if (id >= -1 && id <= 65535 && (id || GetLastError() == 0)) finish_id = std::to_string(id);
        }
        progress = control(process, review, {L"msctls_progress32"}) ? "yes" : "no";
        Windows controls{process.pid};
        EnumChildWindows(review, collect, reinterpret_cast<LPARAM>(&controls));
        require(!controls.full, "control-census");
        completed = "no";
        for (size_t slot = 0; slot < controls.count; ++slot) {
          const auto item = controls.rows[slot];
          if (kind(item) == L"Static" && caption(item).rfind(L"Operation completed.", 0) == 0) {
            completed = "yes";
            break;
          }
        }
      }
    }
  } catch (const char*) { /* Leave any unproved facts unknown. */ }
  std::printf("HUB_WINDOWS_RECOVERY_WINDOW sample=%s elapsedMs=%llu setup=%s wizard=%s modal=%s title=%s buttonId1=%s buttonEnabled=%s finishId=%s progress=%s completed=%s\n",
    sample, static_cast<unsigned long long>(GetTickCount64() - started), state, wizard, modal,
    title, button, enabled, finish_id.c_str(), progress, completed);
  std::fflush(stdout);
}

void run_maintenance(const std::wstring& setup, const std::wstring& stage, const std::wstring& root,
    const Process* app, const std::wstring& version, bool interrupt = false, bool recovery = false) {
  Process process;
  process.launch(setup, stage, L" /NOLAUNCH /D=" + root,
    interrupt ? JobMode::interruption : JobMode::none);
  const auto title = L"Diagnostic Hub Setup " + version;
  auto wizard = [&] { return top(process, L"#32770", title); };
  auto page = [&](const wchar_t* label, unsigned limit, const char* reason) {
    return await_window(process, limit, reason, [&] {
      const auto window = wizard();
      return control(process, window, {L"Static", label}) ? window : nullptr;
    });
  };
  auto first = await_window(process, 55000, "welcome", [&] {
    const auto window = wizard();
    return control(process, window, {L"Button", L"Next >", 1}) ? window : nullptr;
  });
  click(process, first, {L"Button", L"Next >", 1});
  auto location = page(L"Application location", 5000, "location-page");
  const auto edit = control(process, location, {L"Edit"});
  require(owned(process, edit) && caption(edit) == root, "location-root");
  click(process, location, {L"Button", L"Next >", 1}, 25000);
  auto options = page(L"Options and maintenance", 5000, "options-page");
  choose_maintenance(process, options, recovery ? L"Recover previous state" : L"Repair application");
  click(process, options, {L"Button", L"Next >", 1});
  const auto review = page(L"Review", 5000, "review-page");
  DWORD wizard_pid=0;
  const auto wizard_thread=GetWindowThreadProcessId(review,&wizard_pid);
  require(wizard_thread && wizard_pid==process.pid && stable_busy_wizard(process,review,wizard_thread),
    "review-wizard-identity");
  const auto choices = recovery ? L"Shortcut and launch choices do not apply to this action." :
    L"Start menu: Yes    Desktop: No    Launch: No";
  auto verify_review = [&] {
    const auto target = control(process, review, {L"Edit", nullptr, 61001});
    require(owned(process, target) && (GetWindowLongPtrW(target, GWL_STYLE) & ES_READONLY) &&
      caption(target) == root && control(process, review, {L"Static", choices, 61002}) &&
      control(process, review, {L"Static", (L"Setup version: " + version + L"    Installed version: " + version).c_str()}),
      "review-values");
  };
  verify_review();
  if (app) require(app->alive(), "app-died-before-repair");
  if (interrupt) {
    const auto apply = control(process, review, {L"Button", L"Repair", 1});
    dispatch_known_button(process, review, apply, L"Repair");
    phase("interrupt-repair-dispatched");
    interrupt_at_checkpoint(process, root);
    phase("interrupted-owned-job-retired");
    return;
  }
  if (recovery) {
    phase("recovery-review-observed");
    std::array<char, 64> grant{};
    require(std::fgets(grant.data(), static_cast<int>(grant.size()), stdin) &&
      std::string(grant.data()) == "ROLLBACK_REVIEW_ADMITTED\n" &&
      stable_busy_wizard(process, review, wizard_thread), "recovery-review-admission");
    verify_review();
  }
  click(process, review, {L"Button", recovery ? L"Recover" : L"Repair", 1});
  phase(recovery ? "recovery-dispatched" : app ? "busy-repair-dispatched" : "repair-dispatched");
  if (app) {
    unsigned samples = 0;
    auto next_sample = GetTickCount64() + 3500;
    const auto blocked = await_window(process, 35000, "busy-refusal", [&] {
      const auto now = GetTickCount64();
      if (now >= next_sample && samples < 6) {
        busy_modal_sample(process, ++samples);
        next_sample = now + 5000;
      }
      Windows windows{process.pid};
      require(EnumWindows(collect, reinterpret_cast<LPARAM>(&windows)) && !windows.full, "window-census");
      HWND matching = nullptr;
      for (size_t slot = 0; slot < windows.count; ++slot) {
        const auto dialog = windows.rows[slot];
        if (kind(dialog) != L"#32770" || GetWindow(dialog,GW_OWNER) != review ||
          !control(process,dialog,{L"Static",busy_body})) continue;
        const auto button=control(process,dialog,{L"Button",L"OK"});
        if (button && IsWindowEnabled(button)) matching=take(matching,dialog);
      }
      return matching;
    });
    require(app->alive(), "app-died-on-refusal");
    phase("busy-refusal-observed");
    acknowledge_busy(process,review,blocked);
    phase("busy-modal-acknowledged");
    close_busy_wizard(process,review,wizard_thread,version);
  } else {
    const auto started = GetTickCount64();
    const std::array<ULONGLONG, 4> sample_after{10000, 30000, 65000, 105000};
    const std::array<const char*, 4> sample_names{"1", "2", "3", "4"};
    size_t sample_index = 0;
    HWND finish = nullptr;
    try {
      finish = await_window(process, 130000, "repair-finish", [&] {
        if (recovery && sample_index < sample_after.size() && GetTickCount64() - started >= sample_after[sample_index]) {
          sample_recovery(process, review, wizard_thread, title, sample_names[sample_index++], started);
        }
        // Keep following the already verified wizard even if its caption changes.
        const auto window = recovery ? (stable_busy_wizard(process, review, wizard_thread) ? review : nullptr) : wizard();
        const auto button = control(process, window, {L"Button", L"Finish", 1});
        return button && IsWindowEnabled(button) ? window : nullptr;
      });
    } catch (const char*) {
      if (recovery) sample_recovery(process, review, wizard_thread, title, "finish-missing", started);
      throw;
    }
    if (recovery) {
      sample_recovery(process, review, wizard_thread, title, "finish-present", started);
      require(finish == review && stable_busy_wizard(process, review, wizard_thread) &&
        IsWindowEnabled(review) && !visible_owned_modal(process, review), "recovery-finish-identity");
    }
    click(process, finish, {L"Button", L"Finish", 1});
    process.exit(0);
    phase(recovery ? "recovery-finish-exit-zero" : "repair-finish-exit-zero");
  }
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
    std::array<wchar_t, 512> work{};
    const auto size = GetCurrentDirectoryW(static_cast<DWORD>(work.size()), work.data());
    require(size && size < work.size(), "stage");
    const std::wstring stage(work.data(), size);
    const auto setup = stage + L"\\Diagnostic-Hub-Windows-x64-Setup.exe";
    if (mode == L"public-busy") {
      Process app;
      const auto window = launch_app(app, root);
      try { run_maintenance(setup, stage, root, &app, version); }
      catch (const char* reason) {
        try { if (app.alive()) close_app(app, window); } catch (const char*) { }
        throw reason;
      }
      close_app(app, window);
    } else if (mode == L"repair") {
      run_maintenance(setup, stage, root, nullptr, version);
    } else if (mode == L"interrupt-repair") {
      run_maintenance(setup, stage, root, nullptr, version, true);
    } else if (mode == L"recover") {
      run_maintenance(setup, stage, root, nullptr, version, false, true);
    } else if (mode == L"app-job-retirement") {
      run_app_job_retirement(root);
    } else require(false, "mode");
    return 0;
  } catch (const char* reason) {
    std::printf("HUB_WINDOWS_MAINTENANCE refused-%s\n", reason);
    return 1;
  } catch (...) {
    std::puts("HUB_WINDOWS_MAINTENANCE refused-exception");
    return 1;
  }
}
