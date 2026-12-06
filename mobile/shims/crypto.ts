import { cryptoShim } from './node';
export default cryptoShim;
export const createHash = cryptoShim.createHash;
export const randomUUID = cryptoShim.randomUUID;
