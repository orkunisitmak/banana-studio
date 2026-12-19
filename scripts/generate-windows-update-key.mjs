import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { derivePublicKey } from '../desktop/shared/updateManifest.mjs';

const root=path.resolve(import.meta.dirname,'..');
const args=process.argv.slice(2);
const publicKeyPath=path.resolve(root,args[0]==='--public-key'&&args[1]?args[1]:'desktop/windows/Resources/UpdatePublicKey.txt');
const keys=generateKeyPairSync('ed25519');
const seed=keys.privateKey.export({format:'der',type:'pkcs8'}).subarray(-32).toString('base64');
const publicKey=derivePublicKey(seed);
fs.mkdirSync(path.dirname(publicKeyPath),{recursive:true});
fs.writeFileSync(publicKeyPath,publicKey+'\n');
console.error('Wrote the Windows update public key to '+publicKeyPath+'. Store the private key only in the UPDATE_SIGNING_PRIVATE_KEY GitHub secret; never commit or log it.');
console.log(JSON.stringify({publicKey,UPDATE_SIGNING_PRIVATE_KEY:seed},null,2));
