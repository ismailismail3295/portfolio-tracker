import { sqliteTable, text, real, integer } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const stocks = sqliteTable("stocks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  name: text("name").notNull(),
  currency: text("currency").notNull().default("EUR"),
  avgBuyPrice: real("avg_buy_price"), // average purchase price in EUR
  shares: real("shares"), // number of shares owned
  monthlySavings: real("monthly_savings"), // monthly savings rate in EUR
  notes: text("notes"),
});

export const insertStockSchema = createInsertSchema(stocks).omit({ id: true });
export type InsertStock = z.infer<typeof insertStockSchema>;
export type Stock = typeof stocks.$inferSelect;
