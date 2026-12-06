import { pathShim } from './node';
export default pathShim;
export const { join, resolve, dirname, basename, extname, sep } = pathShim;
