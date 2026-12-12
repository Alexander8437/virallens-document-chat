const BASE=process.env.NEXT_PUBLIC_API_URL||"http://localhost:4000/api";
export function getToken(){if(typeof window==="undefined")return "";return localStorage.getItem("vl_token")||""}
export function setToken(token:string){localStorage.setItem("vl_token",token)}
export function clearToken(){localStorage.removeItem("vl_token")}
export async function api<T>(path:string,options:RequestInit={}):Promise<T>{
  const headers=new Headers(options.headers);
  const token=getToken();if(token)headers.set("Authorization",`Bearer ${token}`);
  if(options.body && !(options.body instanceof FormData))headers.set("Content-Type","application/json");
  const response=await fetch(`${BASE}${path}`,{...options,headers});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Something went wrong.");
  return data as T;
}
export function fileUrl(id:string){return `${BASE}/documents/${id}/download`}
