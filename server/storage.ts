import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import { stocks, type Stock, type InsertStock } from "@shared/schema";

const sqlite = new Database("portfolio.db");
const db = drizzle(sqlite);

// Create tables
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS stocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticker TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'EUR',
    avg_buy_price REAL,
    shares REAL,
    monthly_savings REAL,
    notes TEXT
  )
`);

export interface IStorage {
  getAllStocks(): Stock[];
  getStock(id: number): Stock | undefined;
  createStock(data: InsertStock): Stock;
  updateStock(id: number, data: Partial<InsertStock>): Stock | undefined;
  deleteStock(id: number): boolean;
}

export class Storage implements IStorage {
  getAllStocks(): Stock[] {
    return db.select().from(stocks).all();
  }

  getStock(id: number): Stock | undefined {
    return db.select().from(stocks).where(eq(stocks.id, id)).get();
  }

  createStock(data: InsertStock): Stock {
    return db.insert(stocks).values(data).returning().get();
  }

  updateStock(id: number, data: Partial<InsertStock>): Stock | undefined {
    return db.update(stocks).set(data).where(eq(stocks.id, id)).returning().get();
  }

  deleteStock(id: number): boolean {
    const result = db.delete(stocks).where(eq(stocks.id, id)).run();
    return result.changes > 0;
  }
}

export const storage = new Storage();
