import * as Schema from "effect/Schema";

export const ClassifierSettings = Schema.Struct({
  apiKey: Schema.Redacted(Schema.String),
  model: Schema.String,
  apiUrl: Schema.String,
});
