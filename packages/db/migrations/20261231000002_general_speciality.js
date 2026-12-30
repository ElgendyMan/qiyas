/** "general" speciality: for jobs outside frontend / support / sales. */
export const up = (pgm) => {
  pgm.sql(`ALTER TYPE speciality ADD VALUE IF NOT EXISTS 'general'`);
};

// Postgres cannot drop an enum value.
export const down = () => {};
