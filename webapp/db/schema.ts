import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const stations = sqliteTable("stations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type", { enum: ["buoy", "land"] }).notNull(),
  location: text("location").notNull(),
  createdAt: text("created_at").default("(datetime('now'))"),
});

export type Station = typeof stations.$inferSelect;
export type NewStation = typeof stations.$inferInsert;

