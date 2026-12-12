  // Private two-party quit controller. It does not override validation or the will-quit veto.
  const bridgeRoot = process.env.HUB_QUIT_BRIDGE_ROOT;
  const bridgeChallenge = process.env.HUB_QUIT_BRIDGE_CHALLENGE;
  if (bridgeRoot && /^[0-9a-f]{64}$/.test(bridgeChallenge ?? "")) {
    const qfs = require("node:fs"), qp = require("node:path");
    const entry = qfs.lstatSync(bridgeRoot);
    if (!qp.isAbsolute(bridgeRoot) || qfs.realpathSync(bridgeRoot) !== bridgeRoot ||
        !entry.isDirectory() || entry.uid !== process.getuid() || (entry.mode & 0o777) !== 0o700)
      throw Error("Private quit bridge root refused.");
    const emit = (name, data) => qfs.writeFileSync(qp.join(bridgeRoot, name), JSON.stringify(data), {flag: "wx", mode: 0o600});
    let first = true;
    import_electron.app.on("will-quit", () => {
      if (!first) return;
      first = false;
      const observer = __memoryNativeQuit;
      const packaged = import_electron.app.isPackaged;
      const archive = import_electron.app.getAppPath();
      try {
        emit("barrier.json", {pid:process.pid, packaged, archive, challenge:bridgeChallenge,
          ready:observer.ready, error:observer.error, released:observer.release,
          snapshot:observer.ready && !observer.error ? __memoryNativeSnapshot() : null});
      } catch { return; }
      if (!packaged || archive !== qp.join(process.resourcesPath,"app.asar") ||
          observer.error || !observer.ready || observer.release) return;
      const until = process.hrtime.bigint() + 10_000_000_000n;
      const interval = setInterval(() => {
        if (process.hrtime.bigint() > until) { clearInterval(interval); return; }
        let fd;
        try {
          fd = qfs.openSync(qp.join(bridgeRoot,"ack"), qfs.constants.O_RDONLY | qfs.constants.O_NOFOLLOW | qfs.constants.O_NONBLOCK);
        } catch (err) { if (err.code !== "ENOENT") clearInterval(interval); return; }
        clearInterval(interval);
        try {
          const st=qfs.fstatSync(fd);
          if (!st.isFile() || st.nlink!==1 || st.uid!==process.getuid() || (st.mode&0o777)!==0o600 || st.size!==64) return;
          const bytes=Buffer.alloc(65);
          if(qfs.readSync(fd,bytes,0,65,0)!==64 || bytes.subarray(0,64).toString("ascii")!==bridgeChallenge) return;
          if(observer.ready && !observer.error && !observer.release) observer.allow();
        } finally { qfs.closeSync(fd); }
      },25);
      interval.unref();
    });
  }
