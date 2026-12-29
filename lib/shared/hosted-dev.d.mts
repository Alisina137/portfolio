export const HOSTED_DEV: Readonly<{project:string;branch:string;host:string;database:string}>;
export function hostedDevURL(raw:unknown,role:'portfolio_runtime'|'portfolio_migrator',env?:Record<string,string|undefined>):string;
