import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 3001),
  databaseUrl:
    process.env.DATABASE_URL || 'postgresql://postgres@localhost:5432/parking_gis',
  tdxClientId: process.env.TDX_CLIENT_ID?.trim() || '',
  tdxClientSecret: process.env.TDX_CLIENT_SECRET?.trim() || '',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:9000',
};

export function hasTdxCredentials(): boolean {
  return Boolean(env.tdxClientId && env.tdxClientSecret);
}
