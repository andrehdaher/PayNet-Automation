import mongoose from "mongoose";
import { errors } from "playwright";
export const  connectDatabase  = async ()=>{
    const url = process.env.MONGO_URI
    if(!url){
        throw new errors ('MONGO_URI is not defined in the environment variables');

    }
        try{
           await mongoose.connect(url)
            console.log("[MongoDB] Connected successfully");
        }catch (error) {
    console.error("[MongoDB] Connection failed:", error.name);

    throw error;
  }
}