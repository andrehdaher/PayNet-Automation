import "dotenv/config";
import mongoose from "mongoose";

export const connectDatabase = async () => {

  const url = process.env.MONGO_URI;

  if (!url) {
    throw new Error(
      "MONGO_URI is not defined in the environment variables"
    );
  }

  try {

    await mongoose.connect(url, {
      dbName: "paynet_automation",
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 10,
    });

    console.log("[MongoDB] Connected successfully");

    console.log(
      "[MongoDB] Database:",
      mongoose.connection.name
    );

  } catch (error) {

    console.error(
      "[MongoDB] Connection failed:",
      error.name
    );

    throw error;
  }
};