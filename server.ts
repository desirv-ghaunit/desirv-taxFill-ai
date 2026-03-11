import "dotenv/config";
import express from "express";
import { createServer as createViteServer } from "vite";
import { PrismaClient } from "@prisma/client";
import path from "path";
import { google } from "googleapis";
import fs from "fs";
import admin from "firebase-admin";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import cookieParser from "cookie-parser";
import { createClient } from "@supabase/supabase-js";

const prisma = new PrismaClient();
const JWT_SECRET = process.env.JWT_SECRET || "taxfill-secret-key-2024";

// Initialize Supabase
const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = (supabaseUrl && supabaseAnonKey) ? createClient(supabaseUrl, supabaseAnonKey) : null;

// Initialize Firebase Admin
const firebaseProjectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
let db: admin.firestore.Firestore | null = null;

if (firebaseProjectId) {
  admin.initializeApp({
    projectId: firebaseProjectId
  });
  db = admin.firestore();
  console.log("Firebase Admin initialized with Firestore.");
} else {
  console.warn("FIREBASE_PROJECT_ID not set. Authentication middleware and Firestore will be disabled.");
}

// Authentication Middleware
const authenticate = async (req: any, res: any, next: any) => {
  // Check for JWT in cookies first (Custom Auth)
  const token = req.cookies?.token;
  
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      req.user = { uid: decoded.userId, email: decoded.email, name: decoded.name, custom: true };
      return next();
    } catch (error) {
      console.error("JWT verification failed:", error);
    }
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const bearerToken = authHeader.split("Bearer ")[1];

  // Try Supabase verification first
  if (supabase) {
    try {
      const { data: { user }, error } = await supabase.auth.getUser(bearerToken);
      if (user && !error) {
        req.user = { 
          uid: user.id, 
          email: user.email, 
          name: user.user_metadata?.full_name || user.email,
          supabase: true 
        };
        return next();
      }
    } catch (error) {
      console.error("Supabase token verification failed:", error);
    }
  }

  // Fallback to Firebase verification
  if (firebaseProjectId) {
    try {
      const decodedToken = await admin.auth().verifyIdToken(bearerToken);
      req.user = decodedToken;
      return next();
    } catch (error) {
      console.error("Firebase token verification failed:", error);
    }
  }

  res.status(401).json({ error: "Invalid token" });
};

// Verify database connection on startup
async function checkDatabaseConnection() {
  try {
    await prisma.$connect();
    console.log("Successfully connected to the database via Prisma.");
    return true;
  } catch (error) {
    console.error("FAILED to connect to the database:", error);
    if (!process.env.DATABASE_URL) {
      console.warn("DATABASE_URL is not set. Prisma is using the default URL from schema.prisma (likely SQLite).");
    }
    return false;
  }
}

const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI || process.env.GOOGLE_REDIRECT || `${process.env.APP_URL}/auth/google/callback`
);

console.log("Google OAuth Client ID:", process.env.GOOGLE_CLIENT_ID ? "Set" : "Not Set");
console.log("Google OAuth Client Secret:", process.env.GOOGLE_CLIENT_SECRET ? "Set" : "Not Set");
console.log("Google OAuth Redirect URI:", process.env.GOOGLE_REDIRECT_URI || process.env.GOOGLE_REDIRECT || `${process.env.APP_URL}/auth/google/callback`);

const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));

  const isConnected = await checkDatabaseConnection();

  // Seed default settings if not exists
  const seedSettings = async () => {
    if (!isConnected) return;
    try {
      const defaultSettings = [
        { key: 'taxSites', value: JSON.stringify([
          { name: 'FreeTaxUSA', url: 'https://www.freetaxusa.com' },
          { name: 'TurboTax', url: 'https://turbotax.intuit.com' },
          { name: 'OLT', url: 'https://www.olt.com' }
        ])},
        { key: 'defaultFilingYear', value: '2024' },
        { key: 'autoMergeEnabled', value: 'true' }
      ];

      for (const s of defaultSettings) {
        await prisma.setting.upsert({
          where: { key: s.key },
          update: {},
          create: s,
        });
      }
    } catch (error) {
      console.error("Failed to seed settings:", error);
    }
  };
  await seedSettings();

  // Google OAuth Routes
  app.get("/api/auth/google/url", (req, res) => {
    const url = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: DRIVE_SCOPES,
      prompt: 'consent'
    });
    res.json({ url });
  });

  // Email/Password Auth Routes
  app.post("/api/auth/register", async (req, res) => {
    try {
      const { email, password, name } = req.body;
      
      if (!email || !password) {
        return res.status(400).json({ error: "Email and password are required" });
      }

      const existingUser = await prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        return res.status(400).json({ error: "User already exists" });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      const user = await prisma.user.create({
        data: {
          email,
          password: hashedPassword,
          name
        }
      });

      const token = jwt.sign(
        { userId: user.id, email: user.email, name: user.name },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.cookie('token', token, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
      });

      res.json({ 
        user: { id: user.id, email: user.email, name: user.name }
      });
    } catch (error) {
      console.error("Registration failed:", error);
      res.status(500).json({ error: "Registration failed" });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    try {
      const { email, password } = req.body;
      
      if (!email || !password) {
        return res.status(400).json({ error: "Email and password are required" });
      }

      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      const isPasswordValid = await bcrypt.compare(password, user.password);
      if (!isPasswordValid) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      const token = jwt.sign(
        { userId: user.id, email: user.email, name: user.name },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.cookie('token', token, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
      });

      res.json({ 
        user: { id: user.id, email: user.email, name: user.name }
      });
    } catch (error) {
      console.error("Login failed:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.post("/api/auth/demo", async (req, res) => {
    try {
      // For demo purposes, we'll use a hardcoded demo user
      // In a real app, you might want to create this user if it doesn't exist
      const demoEmail = "demo@example.com";
      const demoName = "Demo User";
      
      let user = await prisma.user.findUnique({ where: { email: demoEmail } });
      
      if (!user) {
        // Create demo user if not exists
        const hashedPassword = await bcrypt.hash("demo-password-123", 10);
        user = await prisma.user.create({
          data: {
            email: demoEmail,
            password: hashedPassword,
            name: demoName
          }
        });
      }

      const token = jwt.sign(
        { userId: user.id, email: user.email, name: user.name },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.cookie('token', token, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
      });

      res.json({ 
        user: { id: user.id, email: user.email, name: user.name }
      });
    } catch (error) {
      console.error("Demo login failed:", error);
      res.status(500).json({ error: "Demo login failed" });
    }
  });

  app.post("/api/auth/guest", async (req, res) => {
    try {
      const guestId = Math.random().toString(36).substring(2, 11);
      const guestEmail = `guest_${guestId}@taxfill.local`;
      const guestName = `Guest ${guestId}`;
      
      const hashedPassword = await bcrypt.hash(Math.random().toString(), 10);
      const user = await prisma.user.create({
        data: {
          email: guestEmail,
          password: hashedPassword,
          name: guestName
        }
      });

      const token = jwt.sign(
        { userId: user.id, email: user.email, name: user.name, isGuest: true },
        JWT_SECRET,
        { expiresIn: '24h' }
      );

      res.cookie('token', token, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: 24 * 60 * 60 * 1000
      });

      res.json({ 
        user: { id: user.id, email: user.email, name: user.name, isGuest: true }
      });
    } catch (error) {
      console.error("Guest login failed:", error);
      res.status(500).json({ error: "Guest login failed" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    res.clearCookie('token', {
      httpOnly: true,
      secure: true,
      sameSite: 'none'
    });
    res.json({ success: true });
  });

  app.get("/api/auth/me", async (req: any, res) => {
    const token = req.cookies?.token;
    if (!token) return res.status(401).json({ error: "Not authenticated" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
      if (!user) return res.status(404).json({ error: "User not found" });

      res.json({ 
        user: { id: user.id, email: user.email, name: user.name }
      });
    } catch (error) {
      res.status(401).json({ error: "Invalid token" });
    }
  });

  app.get("/auth/google/callback", async (req, res) => {
    const { code } = req.query;
    try {
      const { tokens } = await oauth2Client.getToken(code as string);
      oauth2Client.setCredentials(tokens);
      
      // In a real app, you'd store these tokens in a session or database
      // For this demo, we'll just keep them in memory or send back to client
      
      res.send(`
        <html>
          <body>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'GOOGLE_AUTH_SUCCESS', tokens: ${JSON.stringify(tokens)} }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
            <p>Authentication successful. This window should close automatically.</p>
          </body>
        </html>
      `);
    } catch (error) {
      console.error("Error getting tokens", error);
      res.status(500).send("Authentication failed");
    }
  });

  // API Routes
  app.get("/api/settings", authenticate, async (req: any, res) => {
    try {
      const settings = await prisma.setting.findMany();
      const result: any = {};
      settings.forEach(s => {
        try {
          result[s.key] = JSON.parse(s.value);
        } catch {
          result[s.key] = s.value;
        }
      });
      res.json(result);
    } catch (error) {
      console.error("Failed to fetch settings:", error);
      res.status(500).json({ error: "Failed to fetch settings" });
    }
  });

  app.post("/api/settings", authenticate, async (req: any, res) => {
    try {
      const settings = req.body;
      for (const [key, value] of Object.entries(settings)) {
        await prisma.setting.upsert({
          where: { key },
          update: { value: typeof value === 'string' ? value : JSON.stringify(value) },
          create: { key, value: typeof value === 'string' ? value : JSON.stringify(value) },
        });
      }
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to save settings:", error);
      res.status(500).json({ error: "Failed to save settings" });
    }
  });

  app.get("/api/clients", authenticate, async (req: any, res) => {
    try {
      const userId = req.user?.uid;
      const clients = await prisma.client.findMany({
        where: userId ? { userId } : {},
        orderBy: { created_at: 'desc' }
      });
      res.json(clients.map(c => ({ ...c, data: c.data })));
    } catch (error) {
      console.error("Failed to fetch clients:", error);
      res.status(500).json({ error: "Failed to fetch clients" });
    }
  });

  app.get("/api/clients/:id/logs", authenticate, async (req: any, res) => {
    try {
      const logs = await prisma.log.findMany({
        where: { clientId: req.params.id },
        orderBy: { timestamp: 'desc' }
      });
      res.json(logs);
    } catch (error) {
      console.error("Failed to fetch logs:", error);
      res.status(500).json({ error: "Failed to fetch logs" });
    }
  });

  app.post("/api/clients", authenticate, async (req: any, res) => {
    try {
      const { id, name, email, data, action = 'Profile Created', googleTokens, fileData } = req.body;
      const userId = req.user?.uid;
      const ssn = data?.personalInfo?.ssn;

      let clientId = id;
      let finalAction = action;
      let driveFileId = null;

      // Handle Google Drive Upload if tokens and file data provided
      if (googleTokens && fileData) {
        try {
          const auth = new google.auth.OAuth2();
          auth.setCredentials(googleTokens);
          const drive = google.drive({ version: 'v3', auth });
          
          const response = await drive.files.create({
            requestBody: {
              name: `TaxDoc_${name}_${new Date().getTime()}.pdf`,
              mimeType: 'application/pdf',
            },
            media: {
              mimeType: 'application/pdf',
              body: Buffer.from(fileData, 'base64'),
            },
          });
          driveFileId = response.data.id;
        } catch (error) {
          console.error("Google Drive upload failed", error);
        }
      }

      let existing = null;
      if (ssn) {
        // Check for existing client with same SSN
        const clients = await prisma.client.findMany();
        existing = clients.find(c => {
          const cData = c.data as any;
          return cData?.personalInfo?.ssn === ssn;
        });
      }

      // If not found by SSN, try finding by ID
      if (!existing && clientId) {
        existing = await prisma.client.findUnique({ where: { id: clientId } });
      }
      
      if (existing) {
        clientId = existing.id;
        finalAction = action === 'Profile Created' ? 'Profile Auto-Merged' : action;
        const existingData = existing.data as any;
        
        // Conflict detection logic
        const conflicts: string[] = [];
        if (existingData.personalInfo?.lastName && data.personalInfo?.lastName && 
            existingData.personalInfo.lastName !== data.personalInfo.lastName) {
          conflicts.push(`Last Name: ${existingData.personalInfo.lastName} -> ${data.personalInfo.lastName}`);
        }

        // Merge logic
        const mergedData = {
          ...existingData,
          personalInfo: { ...existingData.personalInfo, ...data.personalInfo },
          income: {
            w2: [...(existingData.income?.w2 || []), ...(data.income?.w2 || [])],
            interest1099INT: [...(existingData.income?.interest1099INT || []), ...(data.income?.interest1099INT || [])],
          },
          healthInsurance1095A: [...(existingData.healthInsurance1095A || []), ...(data.healthInsurance1095A || [])],
          ctStateInfo: { ...(existingData.ctStateInfo || {}), ...(data.ctStateInfo || {}) },
          credentials: [...(existingData.credentials || []), ...(data.credentials || [])],
          deductions: [...(existingData.deductions || []), ...(data.deductions || [])],
          credits: [...(existingData.credits || []), ...(data.credits || [])],
          notes: [...(existingData.notes || []), ...(data.notes || [])],
          files: [...(existingData.files || []), ...(data.files || [])],
          filingStatus: data.filingStatus || existingData.filingStatus
        };

        // Deduplicate
        mergedData.income.w2 = Array.from(new Map(mergedData.income.w2.map((item: any) => [item.employerEin + item.wages, item])).values());
        mergedData.income.interest1099INT = Array.from(new Map((mergedData.income.interest1099INT || []).map((item: any) => [item.payerName + item.interestIncome, item])).values());
        mergedData.credentials = Array.from(new Map((mergedData.credentials || []).map((item: any) => [item.site + item.username, item])).values());
        mergedData.healthInsurance1095A = Array.from(new Map((mergedData.healthInsurance1095A || []).map((item: any) => [item.policyNumber + item.issuerName, item])).values());
        mergedData.deductions = Array.from(new Map((mergedData.deductions || []).map((item: any) => [item.type + item.amount, item])).values());
        mergedData.credits = Array.from(new Map((mergedData.credits || []).map((item: any) => [item.type + item.amount, item])).values());

        await prisma.client.update({
          where: { id: existing.id },
          data: { 
            data: mergedData, 
            name: name || existing.name,
            driveFileId: driveFileId || existing.driveFileId
          }
        });
        
        const conflictDetails = conflicts.length > 0 ? ` Conflicts resolved (prioritized new): ${conflicts.join(', ')}` : '';
        await prisma.log.create({
          data: {
            clientId: existing.id,
            action: finalAction,
            details: `Merged data into profile.${conflictDetails}`
          }
        });

        return res.json({ success: true, merged: true, id: existing.id, conflicts });
      }

      await prisma.client.create({
        data: {
          id: clientId,
          userId,
          name,
          email,
          data,
          driveFileId
        }
      });

      await prisma.log.create({
        data: {
          clientId,
          action: finalAction,
          details: `Initial profile data saved`
        }
      });

      res.json({ success: true, id: clientId });
    } catch (error) {
      console.error("Failed to save client:", error);
      res.status(500).json({ error: "Failed to save client" });
    }
  });

  app.put("/api/clients/:id", authenticate, async (req: any, res) => {
    try {
      const { name, data, action = 'Profile Updated' } = req.body;
      await prisma.client.update({
        where: { id: req.params.id },
        data: { name, data }
      });
      
      await prisma.log.create({
        data: {
          clientId: req.params.id,
          action,
          details: `Manual edit saved`
        }
      });
        
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to update client:", error);
      res.status(500).json({ error: "Failed to update client" });
    }
  });

  app.post("/api/clients/merge", authenticate, async (req: any, res) => {
    try {
      const { sourceId, targetId } = req.body;
      const source = await prisma.client.findUnique({ where: { id: sourceId } });
      const target = await prisma.client.findUnique({ where: { id: targetId } });

      if (!source || !target) return res.status(404).json({ error: "Client not found" });

      const sourceData = source.data as any;
      const targetData = target.data as any;

      const mergedData = {
        ...targetData,
        personalInfo: { ...targetData.personalInfo, ...sourceData.personalInfo },
        income: {
          w2: [...(targetData.income?.w2 || []), ...(sourceData.income?.w2 || [])],
          interest1099INT: [...(targetData.income?.interest1099INT || []), ...(sourceData.income?.interest1099INT || [])],
        },
        healthInsurance1095A: [...(targetData.healthInsurance1095A || []), ...(sourceData.healthInsurance1095A || [])],
        ctStateInfo: { ...(targetData.ctStateInfo || {}), ...(sourceData.ctStateInfo || {}) },
        credentials: [...(targetData.credentials || []), ...(sourceData.credentials || [])],
        deductions: [...(targetData.deductions || []), ...(sourceData.deductions || [])],
        credits: [...(targetData.credits || []), ...(sourceData.credits || [])],
        notes: [...(targetData.notes || []), ...(sourceData.notes || [])],
        files: [...(targetData.files || []), ...(sourceData.files || [])],
      };

      mergedData.income.w2 = Array.from(new Map(mergedData.income.w2.map((item: any) => [item.employerEin + item.wages, item])).values());
      mergedData.income.interest1099INT = Array.from(new Map((mergedData.income.interest1099INT || []).map((item: any) => [item.payerName + item.interestIncome, item])).values());
      mergedData.credentials = Array.from(new Map((mergedData.credentials || []).map((item: any) => [item.site + item.username, item])).values());
      mergedData.healthInsurance1095A = Array.from(new Map((mergedData.healthInsurance1095A || []).map((item: any) => [item.policyNumber + item.issuerName, item])).values());
      mergedData.deductions = Array.from(new Map((mergedData.deductions || []).map((item: any) => [item.type + item.amount, item])).values());
      mergedData.credits = Array.from(new Map((mergedData.credits || []).map((item: any) => [item.type + item.amount, item])).values());
      mergedData.notes = Array.from(new Map((mergedData.notes || []).map((item: any) => [item.id || item.text, item])).values());

      await prisma.client.update({
        where: { id: targetId },
        data: { 
          data: mergedData,
          driveFileId: target.driveFileId || source.driveFileId
        }
      });

      // Move tasks and logs
      await prisma.task.updateMany({
        where: { clientId: sourceId },
        data: { clientId: targetId }
      });

      await prisma.log.updateMany({
        where: { clientId: sourceId },
        data: { clientId: targetId }
      });
      
      await prisma.client.delete({ where: { id: sourceId } });

      await prisma.log.create({
        data: {
          clientId: targetId,
          action: "Manual Merge",
          details: `Merged profile ${source.name} into this profile`
        }
      });

      res.json({ success: true, targetId });
    } catch (error) {
      console.error("Failed to merge clients:", error);
      res.status(500).json({ error: "Failed to merge clients" });
    }
  });

  app.delete("/api/clients/:id", authenticate, async (req: any, res) => {
    try {
      await prisma.client.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete client:", error);
      res.status(500).json({ error: "Failed to delete client" });
    }
  });

  // Task API Routes
  app.get("/api/tasks", authenticate, async (req: any, res) => {
    try {
      const userId = req.user?.uid;
      const tasks = await prisma.task.findMany({
        where: {
          client: {
            userId: userId ? userId : undefined
          }
        },
        include: {
          client: true
        },
        orderBy: { due_date: 'asc' }
      });
      res.json(tasks);
    } catch (error) {
      console.error("Failed to fetch tasks:", error);
      res.status(500).json({ error: "Failed to fetch tasks" });
    }
  });

  app.get("/api/clients/:id/tasks", authenticate, async (req: any, res) => {
    try {
      const tasks = await prisma.task.findMany({
        where: { clientId: req.params.id },
        orderBy: { created_at: 'desc' }
      });
      res.json(tasks);
    } catch (error) {
      console.error("Failed to fetch tasks:", error);
      res.status(500).json({ error: "Failed to fetch tasks" });
    }
  });

  app.post("/api/clients/:id/tasks", authenticate, async (req: any, res) => {
    try {
      const { title, description, due_date } = req.body;
      const task = await prisma.task.create({
        data: {
          clientId: req.params.id,
          title,
          description,
          due_date: due_date ? new Date(due_date) : null,
        }
      });
      
      await prisma.log.create({
        data: {
          clientId: req.params.id,
          action: "Task Created",
          details: `Task: ${title}`
        }
      });

      res.json(task);
    } catch (error) {
      console.error("Failed to create task:", error);
      res.status(500).json({ error: "Failed to create task" });
    }
  });

  app.patch("/api/tasks/:id", authenticate, async (req: any, res) => {
    try {
      const { title, description, completed, due_date } = req.body;
      const task = await prisma.task.update({
        where: { id: parseInt(req.params.id) },
        data: {
          title,
          description,
          completed,
          due_date: due_date ? new Date(due_date) : undefined,
        }
      });

      res.json(task);
    } catch (error) {
      console.error("Failed to update task:", error);
      res.status(500).json({ error: "Failed to update task" });
    }
  });

  app.delete("/api/tasks/:id", authenticate, async (req: any, res) => {
    try {
      await prisma.task.delete({
        where: { id: parseInt(req.params.id) }
      });
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete task:", error);
      res.status(500).json({ error: "Failed to delete task" });
    }
  });

  // Firestore API Routes
  app.post("/api/firestore/metadata", authenticate, async (req: any, res) => {
    if (!db) return res.status(500).json({ error: "Firestore not initialized" });
    try {
      const metadata = req.body;
      const docRef = await db.collection("documentMetadata").add({
        ...metadata,
        uploadedAt: admin.firestore.FieldValue.serverTimestamp(),
        userId: req.user?.uid || req.user?.userId
      });
      res.json({ id: docRef.id });
    } catch (error) {
      console.error("Failed to store metadata in Firestore:", error);
      res.status(500).json({ error: "Failed to store metadata" });
    }
  });

  app.post("/api/firestore/extracted-info", authenticate, async (req: any, res) => {
    if (!db) return res.status(500).json({ error: "Firestore not initialized" });
    try {
      const { info, metadataId } = req.body;
      const docRef = await db.collection("extractedTaxInfo").add({
        ...info,
        metadataId,
        processedAt: admin.firestore.FieldValue.serverTimestamp(),
        userId: req.user?.uid || req.user?.userId
      });

      if (metadataId) {
        await db.collection("documentMetadata").doc(metadataId).update({
          extractedDataId: docRef.id,
          status: 'processed'
        });
      }

      res.json({ id: docRef.id });
    } catch (error) {
      console.error("Failed to store extracted info in Firestore:", error);
      res.status(500).json({ error: "Failed to store extracted info" });
    }
  });

  app.get("/api/firestore/documents", authenticate, async (req: any, res) => {
    if (!db) return res.status(500).json({ error: "Firestore not initialized" });
    try {
      const userId = req.user?.uid || req.user?.userId;
      const snapshot = await db.collection("documentMetadata").where("userId", "==", userId).get();
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      res.json(docs);
    } catch (error) {
      console.error("Failed to fetch documents from Firestore:", error);
      res.status(500).json({ error: "Failed to fetch documents" });
    }
  });

  app.get("/api/firestore/extracted-info/:metadataId", authenticate, async (req: any, res) => {
    if (!db) return res.status(500).json({ error: "Firestore not initialized" });
    try {
      const snapshot = await db.collection("extractedTaxInfo").where("metadataId", "==", req.params.metadataId).get();
      if (snapshot.empty) return res.status(404).json({ error: "Not found" });
      const doc = snapshot.docs[0];
      res.json({ id: doc.id, ...doc.data() });
    } catch (error) {
      console.error("Failed to fetch extracted info from Firestore:", error);
      res.status(500).json({ error: "Failed to fetch extracted info" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static("dist"));
    app.get("*", (req, res) => {
      res.sendFile(path.resolve("dist/index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
