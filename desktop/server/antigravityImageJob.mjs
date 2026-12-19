import { runImageJob } from '../../api/_lib/imageJobRunner.ts';
import { runAntigravityImage } from './antigravity.mjs';

export const antigravityImageRunner = {
  runImage: input => runAntigravityImage(input),
};

export const runImageJobWithAntigravity = (db, job, options = {}) =>
  runImageJob(db, job, { ...options, antigravity: options.antigravity ?? antigravityImageRunner });
