# Deployment Guide – Smart Shopping Bahrain

## Prerequisites

- Node.js 18+ and npm
- Git
- Supabase account (supabase.com)
- Vercel account (vercel.com)
- Render account (render.com)
- GitHub repository

---

## 1. Supabase Setup

### 1.1 Create Project

1. Go to [supabase.com](https://supabase.com) and create a new project
2. Note your project URL and keys from Settings → API

### 1.2 Run Database Migrations

```bash
# Install Supabase CLI
npm install -g supabase

# Link to your project
supabase link --project-ref <your-project-ref>

# Run migrations
supabase db push

# Run seed data (development only)
supabase db seed
```

Alternatively, copy and run the SQL from `supabase/migrations/001_initial_schema.sql` directly in the Supabase SQL Editor.

### 1.3 Configure Authentication

1. Go to Authentication → Providers
2. Enable Email provider
3. Set email confirmation to required
4. Configure email templates (optional)
5. Set Site URL to your application URL

### 1.4 Configure Storage

1. Go to Storage
2. Create bucket: `product-images` (public)
3. Create bucket: `avatars` (public)
4. Set upload size limits as needed

### 1.5 Configure Realtime

1. Go to Database → Replication
2. Enable Realtime for these tables:
   - `shopping_lists`
   - `shopping_list_items`
   - `notifications`
   - `shopping_list_members`

### 1.6 Environment Variables

Copy the following from Settings → API:
- Project URL → `VITE_SUPABASE_URL`
- anon/public key → `VITE_SUPABASE_ANON_KEY`
- service_role key → `SUPABASE_SERVICE_ROLE_KEY` (scraper only)

---

## 2. Frontend Deployment (Vercel)

### 2.1 Local Development

```bash
# Clone repository
git clone <repo-url>
cd smart-shopping

# Install dependencies
npm install

# Create environment file
cp .env.example .env
# Fill in your Supabase credentials

# Start development server
npm run dev
```

### 2.2 Deploy to Vercel

1. Push code to GitHub
2. Go to [vercel.com](https://vercel.com) → New Project
3. Import your GitHub repository
4. Configure:
   - Framework Preset: Vite (or auto-detected)
   - Build Command: `npm run build`
   - Output Directory: `dist`
5. Add Environment Variables (all from .env.example)
6. Deploy

### 2.3 Custom Domain (Optional)

1. Go to Project Settings → Domains
2. Add your custom domain
3. Configure DNS records as instructed

### 2.4 Environments

| Environment | Branch | URL |
|-------------|--------|-----|
| Production | `main` | your-domain.com |
| Staging | `staging` | staging.your-domain.com |
| Preview | PR branches | *.vercel.app |

---

## 3. Scraping Worker Deployment (Render)

### 3.1 Create Web Service / Worker

1. Go to [render.com](https://render.com) → New → Background Worker
2. Connect your GitHub repository
3. Configure:
   - Root directory: `workers/scraper`
   - Runtime: Node
   - Build Command: `npm install`
   - Start Command: `npm start`
4. Add Environment Variables:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SCRAPER_PORT=3001`
   - `SCRAPER_LOG_LEVEL=info`

### 3.2 Configure Cron Jobs

In Render, add Cron Jobs for scheduled scraping:

```
# Daily scraping (adjust per source)
0 3 * * *  → npm run scrape:all
```

### 3.3 Health Check

The worker exposes a health endpoint:
```
GET /health → { "status": "ok", "uptime": 12345 }
```

---

## 4. Environment Configuration

### Development (.env)
```bash
VITE_SUPABASE_URL=https://dev-project.supabase.co
VITE_SUPABASE_ANON_KEY=dev-anon-key
VITE_APP_ENV=development
VITE_APP_URL=http://localhost:5173
```

### Staging
```bash
VITE_SUPABASE_URL=https://staging-project.supabase.co
VITE_SUPABASE_ANON_KEY=staging-anon-key
VITE_APP_ENV=staging
VITE_APP_URL=https://staging.your-domain.com
```

### Production
```bash
VITE_SUPABASE_URL=https://prod-project.supabase.co
VITE_SUPABASE_ANON_KEY=prod-anon-key
VITE_APP_ENV=production
VITE_APP_URL=https://your-domain.com
```

---

## 5. Database Backup & Recovery

### Automated Backups
- Supabase Pro plan: Daily automated backups, 7-day retention
- Supabase Free: Manual point-in-time recovery available

### Manual Backup
```bash
# Using Supabase CLI
supabase db dump --data-only > backup_$(date +%Y%m%d).sql

# Full schema + data
supabase db dump > full_backup_$(date +%Y%m%d).sql
```

### Restore
```bash
# Restore from backup
psql -h <db-host> -U postgres -d postgres < backup_file.sql
```

### Recovery Procedure
1. Identify the point-in-time to restore to
2. Use Supabase Dashboard → Database → Backups
3. Select restore point
4. Confirm restore
5. Verify data integrity
6. Update application if schema changed

---

## 6. Monitoring

### Vercel Analytics
- Built-in Web Analytics
- Speed Insights
- Deployment logs

### Supabase Dashboard
- Database query performance
- Auth metrics
- Storage usage
- Realtime connection count

### Render Dashboard
- Worker health and uptime
- Memory/CPU usage
- Deploy logs
- Cron job execution history

---

## 7. Security Checklist

- [ ] Service role key NOT in frontend environment
- [ ] RLS enabled on all tables
- [ ] CORS restricted to application domain
- [ ] Environment variables not committed to Git
- [ ] .env in .gitignore
- [ ] Email verification enabled
- [ ] Strong password policy configured
- [ ] Admin role restricted to trusted users
- [ ] Scraping worker uses service role key securely
- [ ] No secrets in client-side code

---

## 8. Troubleshooting

### Common Issues

**Issue**: RLS blocking legitimate access
- **Solution**: Check policy conditions match user's auth.uid()

**Issue**: Realtime not updating
- **Solution**: Verify table has Realtime enabled in Supabase dashboard

**Issue**: Images not loading
- **Solution**: Check Storage bucket policies and CORS settings

**Issue**: Scraper failing
- **Solution**: Check scraping_logs table for error details

**Issue**: Offline sync not working
- **Solution**: Verify service worker is registered and IndexedDB is accessible
