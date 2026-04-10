import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

export const searchQuery = z.object({
  query: z.string().trim().min(1).max(200),
  page: z.coerce.number().int().min(1).max(500).default(1),
  type: z.enum(["movie", "tv", "multi"]).default("multi"),
  language: z.string().trim().min(2).max(10).optional(),
});

export const idParam = z.object({
  id: z.coerce.number().int().positive(),
});

export const detailsQuery = z.object({
  language: z.string().trim().min(2).max(10).optional(),
});

export const jsonSchema = {
  searchQuery: zodToJsonSchema(searchQuery, { target: "jsonSchema7" }),
  idParam: zodToJsonSchema(idParam, { target: "jsonSchema7" }),
  detailsQuery: zodToJsonSchema(detailsQuery, { target: "jsonSchema7" }),
};
