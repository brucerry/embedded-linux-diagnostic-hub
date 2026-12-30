#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0a00
#include <windows.h>

#include <array>
#include <cstdio>
#include <cwchar>
#include <string>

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

bool same(const std::wstring& a, const std::wstring& b) {
  return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL;
}

std::wstring setting(const wchar_t* name) {
  std::array<wchar_t, 512> text{};
  const auto length = GetEnvironmentVariableW(name, text.data(), static_cast<DWORD>(text.size()));
  require(length && length < text.size(), "environment");
  return {text.data(), length};
}

void pin(Handle& file, const std::wstring& image) {
  file.value = CreateFileW(image.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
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
  void launch(const std::wstring& executable, const std::wstring& cwd, const std::wstring& arguments = {}) {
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
    std::array<wchar_t, 512> current{};
    DWORD length = static_cast<DWORD>(current.size());
    require(QueryFullProcessImageNameW(process.value, 0, current.data(), &length) &&
      same({current.data(), length}, executable) && alive(), "process-image");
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

struct BusyCloseControls {
  HWND button = nullptr;
  const wchar_t* label = nullptr;
  bool enabled = false, modal = false, systemClose = false;
  const char* close = "absent";
  const char* cancel = "absent";
  bool ready() const { return enabled && !modal && (button || systemClose); }
};

BusyCloseControls busy_close_controls(const Process& process, HWND wizard, DWORD thread) {
  BusyCloseControls result;
  if (!stable_busy_wizard(process,wizard,thread)) return result;
  result.enabled = IsWindowEnabled(wizard) != FALSE;
  result.modal = visible_owned_modal(process,wizard) != nullptr;
  if (!result.enabled || result.modal) return result;
  for (const auto* label : {L"Close", L"Cancel"}) {
    const auto button=control(process,wizard,{L"Button",label});
    const bool enabled = button && IsWindowEnabled(button);
    auto& fact = std::wcscmp(label,L"Close") == 0 ? result.close : result.cancel;
    fact = enabled ? "enabled" : button ? "disabled" : "absent";
    if (enabled) {
      result.button=take(result.button,button);
      result.label=label;
    }
  }
  const auto menu=GetSystemMenu(wizard,FALSE);
  const auto state=menu ? GetMenuState(menu,SC_CLOSE,MF_BYCOMMAND) : static_cast<UINT>(-1);
  result.systemClose = (GetWindowLongPtrW(wizard,GWL_STYLE)&WS_SYSMENU) &&
    state!=static_cast<UINT>(-1) && !(state&(MF_DISABLED|MF_GRAYED));
  return result;
}

void close_busy_wizard(const Process& process, HWND wizard, DWORD thread, const std::wstring& version) {
  auto stable=[&] { return stable_busy_wizard(process,wizard,thread); };
  BusyCloseControls selected;
  unsigned samples = 0;
  auto next_sample = GetTickCount64();
  (void)await_window(process,12000,"busy-wizard-close-unavailable",[&] {
    const auto observed = busy_close_controls(process,wizard,thread);
    const auto now = GetTickCount64();
    if (now >= next_sample && samples < 6) {
      std::printf("HUB_WINDOWS_BUSY_CLOSE sample=%u parent=%s modal=%s close=%s cancel=%s system=%s\n",
        ++samples, observed.enabled ? "enabled" : "unconfirmed", observed.modal ? "yes" : "no",
        observed.close, observed.cancel, observed.systemClose ? "enabled" : "unconfirmed");
      std::fflush(stdout);
      next_sample = now + 2000;
    }
    if (!observed.ready()) return static_cast<HWND>(nullptr);
    selected = observed;
    return wizard;
  });
  const auto final = busy_close_controls(process,wizard,thread);
  require(final.ready() && final.button == selected.button &&
    (selected.button ? std::wcscmp(final.label,selected.label) == 0 : final.systemClose),
    "busy-wizard-close-changed");
  if (selected.button) {
    dispatch_known_button(process,wizard,selected.button,selected.label);
    phase(std::wcscmp(selected.label,L"Close")==0 ? "busy-wizard-close-control" : "busy-wizard-cancel-control");
  } else {
    require(stable() && PostMessageW(wizard,WM_CLOSE,0,0),"busy-wizard-close-dispatch");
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
void choose_repair(const Process& process, HWND wizard) {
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
    if (std::wstring(text.data(), count) == L"Repair application") {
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

HWND launch_app(Process& app, const std::wstring& root) {
  app.launch(root + L"\\Diagnostic Hub.exe", root);
  const auto window = await_window(app, 40000, "app-window", [&] {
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

void run_repair(const std::wstring& setup, const std::wstring& stage, const std::wstring& root,
    const Process* app, const std::wstring& version) {
  Process process;
  process.launch(setup, stage, L" /NOLAUNCH /D=" + root);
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
  choose_repair(process, options);
  click(process, options, {L"Button", L"Next >", 1});
  const auto review = page(L"Review", 5000, "review-page");
  DWORD wizard_pid=0;
  const auto wizard_thread=GetWindowThreadProcessId(review,&wizard_pid);
  require(wizard_thread && wizard_pid==process.pid && stable_busy_wizard(process,review,wizard_thread),
    "review-wizard-identity");
  const auto target = control(process, review, {L"Edit", nullptr, 61001});
  require(owned(process, target) && (GetWindowLongPtrW(target, GWL_STYLE) & ES_READONLY) &&
    caption(target) == root &&
    control(process, review, {L"Static", L"Start menu: Yes    Desktop: No    Launch: No", 61002}) &&
    control(process, review, {L"Static", (L"Setup version: " + version + L"    Installed version: " + version).c_str()}), "review-values");
  if (app) require(app->alive(), "app-died-before-repair");
  click(process, review, {L"Button", L"Repair", 1});
  phase(app ? "busy-repair-dispatched" : "repair-dispatched");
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
    const auto finish = await_window(process, 130000, "repair-finish", [&] {
      const auto window = wizard();
      const auto button = control(process, window, {L"Button", L"Finish", 1});
      return button && IsWindowEnabled(button) ? window : nullptr;
    });
    click(process, finish, {L"Button", L"Finish", 1});
    process.exit(0);
    phase("repair-finish-exit-zero");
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
      try { run_repair(setup, stage, root, &app, version); }
      catch (const char* reason) {
        try { if (app.alive()) close_app(app, window); } catch (const char*) { }
        throw reason;
      }
      close_app(app, window);
    } else if (mode == L"repair") {
      run_repair(setup, stage, root, nullptr, version);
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
