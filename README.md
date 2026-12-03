# Smart Shopping – Bahrain

A professional Smart Shopping platform for Bahrain featuring a live product catalogue, collaborative shopping lists, and a dedicated mobile shopping experience.

## Overview

Smart Shopping Bahrain enables two primary user roles:
- **Planner**: Browses the product catalogue, creates shopping lists, assigns them to shoppers
- **Shopper**: Executes shopping lists in-store with a mobile-first interface

## Key Features

- 🛒 Live product catalogue from multiple Bahrain shopping websites
- 🔍 Intelligent product search, filtering, and price comparison
- 📋 Collaborative shopping lists with real-time updates
- 📱 Dedicated mobile shopper mode for in-store use
- 🔔 Real-time notifications and progress tracking
- 📴 Offline shopping list access with sync
- 🔐 Secure authentication and role-based access control

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React, TypeScript, Tailwind CSS, shadcn/ui |
| Backend | Supabase (PostgreSQL, Auth, Realtime, Storage) |
| Scraping | Node.js, modular adapter architecture |
| Hosting | Vercel (frontend), Render (workers) |
| Currency | Bahraini Dinar (BHD) - 3 decimal places |

## Documentation

- [Architecture Blueprint](./docs/architecture-blueprint.md)
- [Database Schema](./docs/database-schema.md)
- [API Contracts](./docs/api-contracts.md)
- [Component Inventory](./docs/component-inventory.md)
- [Deployment Guide](./docs/deployment.md)
- [Project Status](./PROJECT_STATUS.md)

## Development Phases

1. **Phase 1** – Architecture and Planning ✅ (Current)
2. **Phase 2** – Foundation and UI
3. **Phase 3** – User Management and Shopping Lists
4. **Phase 4** – Product Catalogue
5. **Phase 5** – Scraping Engine
6. **Phase 6** – Shopper Mode
7. **Phase 7** – PWA
8. **Phase 8** – Testing and Production

## Getting Started

See [docs/deployment.md](./docs/deployment.md) for setup instructions.

## Environment

Copy `.env.example` to `.env` and configure your Supabase credentials.

## License

Private – All rights reserved.
