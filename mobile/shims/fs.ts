import { fsShim } from './node';
export default fsShim;
export const existsSync = fsShim.existsSync;
export const readFileSync = fsShim.readFileSync;
