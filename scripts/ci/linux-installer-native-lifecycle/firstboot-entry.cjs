'use strict';
const fs=require('original-fs'),p=require('node:path'),a=require('node:assert/strict'),Module=require('node:module');
const {project}=require('./firstboot-diagnostic.cjs');
const root='/home/hub-install-ci',entry=root+'/envelope/app/resources/linux-setup-install.cjs';
const args=process.argv.slice(2);
a.equal(process.getuid(),21394);a.equal(process.geteuid(),21394);a.equal(process.env.HOME,root);
a.deepEqual(args,['--install-directory',root+'/apps/Diagnostic-Hub','--version','0.6.0','--operation','finalize','--terminal','--no-menu']);
const isolated=new Module(entry,module);
isolated.filename=entry;isolated.paths=Module._nodeModulePaths(p.dirname(entry));process.argv[1]=entry;
isolated._compile(project(fs.readFileSync(entry)),entry);
isolated.exports.linuxSetupInstallEntry(args).then(rc=>{process.exitCode=rc},()=>{
    process.stderr.write('Test-only first-boot entry unavailable.\n');
    process.exitCode=78;
});
