import fs from 'node:fs/promises';
import {composeFocusedRunner} from './focused-native-runner.mjs';
const original=await fs.readFile(new URL('./stock-capture.mjs',import.meta.url),'utf8');
const probe=composeFocusedRunner(original,'d1e4adb68faa1ed1138043092bf13b8ceec677772eeb8d299fed01f26b3f35de');
await fs.writeFile(new URL('./focused-run.generated.mjs',import.meta.url),probe,{flag:'wx'});
