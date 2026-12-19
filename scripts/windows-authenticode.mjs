import path from 'node:path';
import { inspectWindowsAuthenticode as inspect } from '../desktop/shared/windowsAuthenticode.mjs';

const script=path.join(import.meta.dirname,'windows-authenticode.ps1');

export function inspectWindowsAuthenticode(root,files,options={}) {
 return inspect(root,files,{...options,scriptPath:script});
}
