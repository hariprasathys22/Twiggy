import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inrToPaise, normalizeAllergen, type DishDietTag } from "@twiggy/shared";
import { loadEnv } from "../config/env.js";
import { loadProjectEnv } from "../config/loadDotenv.js";
import { logger } from "../lib/logger.js";
import { createDbPool } from "./pool.js";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function mapDietTag(raw: RawDish): DishDietTag {
  if (raw.veg_type === "veg" && raw.jain_friendly) {
    return "jain";
  }
  return raw.veg_type;
}

async function seed(): Promise<void> {
  loadProjectEnv();
  const env = loadEnv();
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to seed the database");
  }

  const currentDir = dirname(fileURLToPath(import.meta.url));
  const datasetDir = resolve(currentDir, "../../../twiggy_genie_v1");

  const restaurants = JSON.parse(
    readFileSync(resolve(datasetDir, "restaurants.json"), "utf8")
  ) as RawRestaurant[];
  const dishes = JSON.parse(
    readFileSync(resolve(datasetDir, "dishes.json"), "utf8")
  ) as RawDish[];

  const pool = createDbPool(env.DATABASE_URL);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    for (const r of restaurants) {
      await client.query(
        `INSERT INTO restaurants (id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band, description)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           city = EXCLUDED.city,
           cuisine = EXCLUDED.cuisine,
           lat = EXCLUDED.lat,
           lng = EXCLUDED.lng,
           rating = EXCLUDED.rating,
           open_hours = EXCLUDED.open_hours,
           is_open = EXCLUDED.is_open,
           price_band = EXCLUDED.price_band,
           description = EXCLUDED.description`,
        [
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open,
          r.price_band,
          r.description,
        ]
      );
    }

    // Batch dishes in chunks of 250 for fast seeding over serverless Postgres.
    const CHUNK_SIZE = 250;
    for (let i = 0; i < dishes.length; i += CHUNK_SIZE) {
      const chunk = dishes.slice(i, i + CHUNK_SIZE);
      const values: unknown[] = [];
      const placeholders: string[] = [];

      chunk.forEach((d, idx) => {
        const base = idx * 10;
        placeholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, true, $${base + 8}, $${base + 9}, $${base + 10})`
        );
        values.push(
          d.id,
          d.restaurant_id,
          d.name,
          inrToPaise(d.price),
          mapDietTag(d),
          d.spice_level,
          (d.allergens ?? []).map(normalizeAllergen),
          d.prep_minutes,
          d.rating,
          true
        );
      });

      await client.query(
        `INSERT INTO dishes (id, restaurant_id, name, price_paise, diet_tag, spice_level, allergens, safety_verified, prep_time_minutes, rating, is_available)
         VALUES ${placeholders.join(", ")}
         ON CONFLICT (id) DO UPDATE SET
           restaurant_id = EXCLUDED.restaurant_id,
           name = EXCLUDED.name,
           price_paise = EXCLUDED.price_paise,
           diet_tag = EXCLUDED.diet_tag,
           spice_level = EXCLUDED.spice_level,
           allergens = EXCLUDED.allergens,
           safety_verified = EXCLUDED.safety_verified,
           prep_time_minutes = EXCLUDED.prep_time_minutes,
           rating = EXCLUDED.rating,
           is_available = EXCLUDED.is_available`,
        values
      );
    }

    await client.query("COMMIT");
    logger.info("database_seed_complete", {
      restaurants: restaurants.length,
      dishes: dishes.length,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  logger.error("database_seed_failed", { error: err });
  process.exit(1);
});
