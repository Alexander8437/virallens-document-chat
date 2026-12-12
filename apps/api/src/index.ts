import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import bcrypt from "bcryptjs";
import path from "node:path";
import fs from "node:fs/promises";
import pdfParse from "pdf-parse";
import mammoth from "mammoth";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { readDb, writeDb, initDb } from "./db";
import { requireAuth, tokenFor, id } from "./auth";
import { addEmbeddings, answerQuestion, retrieve, splitChunks } from "./rag";
import { Chat, DocumentRecord, Message } from "./types";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });
dotenv.config({ path: path.resolve(process.cwd(), "apps/api/.env") });
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

const app=express();
const port=Number(process.env.PORT||4000);
const storageDir=path.resolve(process.env.UPLOAD_DIR||"./storage");
const maxBytes=(Number(process.env.MAX_FILE_MB||25))*1024*1024;


app.use(cors({origin:process.env.WEB_ORIGIN||"http://localhost:3000"}));
app.use(express.json({limit:"1mb"}));
app.use("/api", rateLimit(
  {
    windowMs:60_000, limit:120, standardHeaders:true, legacyHeaders:false
  }));
app.get("/api/health", (_req,res) => res.json({
  ok:true,service:"virallens-api"
}));

app.post("/api/auth/signup", async(req,res) => {
  const parsed = z.object({ email: z.string().email().max(254), password: z.string().min(10).max(128)}).safeParse(req.body);
  if(!parsed.success) return res.status(400).json({ error:"Enter a valid email and a password of at least 10 characters."});
  const db = await readDb(); 
  const email = parsed.data.email.toLowerCase().trim();
  if(db.users.some(u => u.email === email)) 
    return res.status(409).json({error:"An account with this email already exists."});
  const user={id: id(), email,passwordHash: await bcrypt.hash(parsed.data.password, 12),    createdAt: new Date().toISOString()};
  db.users.push(user); 
  await writeDb(db);
  res.status(201).json({
    token:tokenFor(user.id), user:{id:user.id, email:user.email}});
});
app.post("/api/auth/login",async(req,res)=>{
  const parsed = z.object({
    email:z.string().email(), password:z.string().min(1)}).safeParse(req.body);
  if(!parsed.success) 
    return res.status(400).json({error:"Enter your email and password."});
  const db=await readDb(); 
  const user=db.users.find(u => u.email === parsed.data.email.toLowerCase().trim());
  if(!user || !(await bcrypt.compare(parsed.data.password,user.passwordHash)))
    return res.status(401).json({error:"Email or password is incorrect."});
  res.json({token:tokenFor(user.id), user:{id:user.id,email:user.email}});
});
app.get("/api/auth/me", requireAuth, 
  async(req,res)=>{
  const db = await readDb(); 
  const user = db.users.find(u => u.id === req.userId);
  res.json({user:{id:user!.id,email:user!.email}});
});

const upload = multer({storage:multer.memoryStorage(), limits: {fileSize:maxBytes,files:1}, fileFilter:(_req,file,cb)=> {
  const ext=path.extname(file.originalname).toLowerCase();
  cb(null,[".pdf",".docx",".txt",".md"].includes(ext));
}});
function cleanFilename(name:string){ 
  return path.basename(name).replace(/[^\w.\- ()]/g,"_").slice(0,180)||"document";
}
async function extract(buffer:Buffer,ext:string):Promise<string>{
  if(ext === ".pdf"){
    const data = await pdfParse(buffer,{pagerender:async(pageData:any)=>{
      const textContent = await pageData.getTextContent({normalizeWhitespace:true});
      const strings = textContent.items.map((item:any)=> item.str).join(" ");
      return `\n---PAGE-${pageData.pageNumber}---\n${strings}\n`;
    }});
    return data.text;
  }
  if(ext === ".docx")
    return (await mammoth.extractRawText({buffer})).value;
  return buffer.toString("utf8");
}
app.get("/api/documents",requireAuth,async(req,res)=>{
  const db=await readDb(); res.json({
    documents:db.documents.filter(d => d.userId === req.userId).sort((a,b) => b.createdAt.localeCompare(a.createdAt)
  )});
});
app.post("/api/documents", requireAuth, (req,res,next) => upload.single("file")(req,res,err =>{
  if(err)
    return res.status(400).json({ error:err.code === "LIMIT_FILE_SIZE"?`File exceeds ${process.env.MAX_FILE_MB||25} MB.`:"Unsupported file or upload error. Use PDF, DOCX, TXT or MD."});
  next();
}),async(req,res)=>{
  if(!req.file)return res.status(400).json({error:"Choose a PDF, DOCX, TXT or MD file."});
  const filename=cleanFilename(req.file.originalname); const ext=path.extname(filename).toLowerCase();
  try{
    const text=await extract(req.file.buffer,ext);
    if(text.trim().length<30)return res.status(422).json({error:"No readable text was found. Scanned PDFs need OCR and are not supported yet."});
    const db=await readDb();
    const previous=db.documents.find(d=>d.userId===req.userId&&d.filename.toLowerCase()===filename.toLowerCase());
    const documentId=id(); const storageName=`${documentId}${ext}`;
    const rawChunks=splitChunks(text,documentId,req.userId!);
    const chunks=await addEmbeddings(rawChunks);
    await fs.writeFile(path.join(storageDir,storageName),req.file.buffer,{mode:0o600});
    if(previous){
      await fs.rm(path.join(storageDir,previous.storageName),{force:true});
      db.documents=db.documents.filter(d=>d.id!==previous.id);
      db.chunks=db.chunks.filter(c=>c.documentId!==previous.id);
    }
    const doc:DocumentRecord={id:documentId,userId:req.userId!,filename,mimeType:req.file.mimetype,size:req.file.size,storageName,createdAt:new Date().toISOString(),chunkCount:chunks.length};
    db.documents.push(doc); db.chunks.push(...chunks); await writeDb(db);
    res.status(201).json({document:doc,replaced:!!previous});
  }catch(e){console.error(e);res.status(500).json({error:"Could not process this file. Try another document."});}
});
app.get("/api/documents/:id/download",requireAuth,async(req,res)=>{
  const db=await readDb(); const doc=db.documents.find(d=>d.id===req.params.id&&d.userId===req.userId);
  if(!doc)return res.status(404).json({error:"Document not found."});
  res.download(path.join(storageDir,doc.storageName),doc.filename);
});
app.delete("/api/documents/:id",requireAuth,async(req,res)=>{
  const db=await readDb(); const doc=db.documents.find(d=>d.id===req.params.id&&d.userId===req.userId);
  if(!doc)return res.status(404).json({error:"Document not found."});
  await fs.rm(path.join(storageDir,doc.storageName),{force:true});
  db.documents=db.documents.filter(d=>d.id!==doc.id); db.chunks=db.chunks.filter(c=>c.documentId!==doc.id);
  // Remove citations to the deleted source from prior chat history.
  db.chats=db.chats.map(c=>({...c,messages:c.messages.map(m=>({...m,sources:m.sources?.filter(s=>s.documentId!==doc.id)}))}));
  await writeDb(db);res.json({ok:true});
});

app.get("/api/chats",requireAuth,async(req,res)=>{
  const db=await readDb();res.json({chats:db.chats.filter(c=>c.userId===req.userId).map(c=>({...c,messages:[]})).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))});
});
app.post("/api/chats",requireAuth,async(req,res)=>{
  const db=await readDb();const chat:Chat={id:id(),userId:req.userId!,title:"New conversation",messages:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  db.chats.push(chat);await writeDb(db);res.status(201).json({chat});
});
app.get("/api/chats/:id",requireAuth,async(req,res)=>{
  const db=await readDb();const chat=db.chats.find(c=>c.id===req.params.id&&c.userId===req.userId);
  if(!chat)return res.status(404).json({error:"Conversation not found."});res.json({chat});
});
app.post("/api/chats/:id/messages",requireAuth,async(req,res)=>{
  const parsed=z.object({message:z.string().trim().min(1).max(4000)}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:"Message must be between 1 and 4,000 characters."});
  const db=await readDb();const chat=db.chats.find(c=>c.id===req.params.id&&c.userId===req.userId);
  if(!chat)return res.status(404).json({error:"Conversation not found."});
  const userMessage:Message={id:id(),role:"user",content:parsed.data.message,createdAt:new Date().toISOString()};
  const ownedDocs=db.documents.filter(d=>d.userId===req.userId);
  const ownedIds=new Set(ownedDocs.map(d=>d.id));
  const candidates=db.chunks.filter(c=>c.userId===req.userId&&ownedIds.has(c.documentId));
  const found=await retrieve(parsed.data.message,candidates,6);
  const result=await answerQuestion(parsed.data.message,found,new Map(ownedDocs.map(d=>[d.id,d.filename])));
  const assistantMessage:Message={id:id(),role:"assistant",content:result.answer,sources:result.sources,createdAt:new Date().toISOString()};
  chat.messages.push(userMessage,assistantMessage);
  if(chat.messages.length===2)chat.title=parsed.data.message.slice(0,58);
  chat.updatedAt=new Date().toISOString();await writeDb(db);
  res.json({userMessage,assistantMessage});
});
app.delete("/api/chats/:id",requireAuth,async(req,res)=>{
  const db=await readDb();const chat=db.chats.find(c=>c.id===req.params.id&&c.userId===req.userId);
  if(!chat)return res.status(404).json({error:"Conversation not found."});
  db.chats=db.chats.filter(c=>c.id!==chat.id);await writeDb(db);res.json({ok:true});
});
app.use((err:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{
  console.error(err);res.status(500).json({error:"Unexpected server error."});
});
void (async()=>{ await fs.mkdir(storageDir,{recursive:true}); await initDb(); app.listen(port,()=>console.log(`ViralLens API listening on http://localhost:${port}`)); })();
