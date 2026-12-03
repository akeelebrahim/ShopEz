import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Link } from 'react-router-dom';
import {
  Shield, Package, ShoppingCart, Users, Activity, Play,
  AlertCircle, CheckCircle2, Clock, RefreshCw, ExternalLink, Zap
} from 'lucide-react';
import { formatBHD, formatRelativeTime } from '@/lib/utils';
import { mockProducts, mockSources, mockScrapingJobs, mockShoppingLists } from '@/lib/mock-data';

export function AdminPage() {
  const totalProducts = mockProducts.length;
  const totalSources = mockSources.length;
  const activeSources = mockSources.filter(s => s.is_enabled).length;
  const recentJobs = mockScrapingJobs;
  const totalLists = mockShoppingLists.length;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Shield className="w-6 h-6 text-primary-600" />
            Administration
          </h1>
          <p className="text-sm text-muted-foreground">Manage products, sources, and system settings</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link to="/admin/scraper-test">
              <Zap className="w-4 h-4 mr-2" />
              Test Scrapers
            </Link>
          </Button>
          <Button>
            <RefreshCw className="w-4 h-4 mr-2" />
            Run All Scrapers
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary-50 text-primary-600">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalProducts}</p>
              <p className="text-xs text-muted-foreground">Products</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{activeSources}/{totalSources}</p>
              <p className="text-xs text-muted-foreground">Active Sources</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50 text-green-600">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{recentJobs.filter(j => j.status === 'completed').length}</p>
              <p className="text-xs text-muted-foreground">Jobs Completed</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-50 text-amber-600">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-bold">{totalLists}</p>
              <p className="text-xs text-muted-foreground">Shopping Lists</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Sources */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Product Sources</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {mockSources.map(source => (
            <div key={source.id} className="flex items-center gap-4 p-3 rounded-lg border border-border">
              <div className={`w-3 h-3 rounded-full ${
                source.status === 'idle' ? 'bg-green-500' :
                source.status === 'running' ? 'bg-blue-500 animate-pulse' :
                source.status === 'error' ? 'bg-red-500' :
                'bg-slate-300'
              }`} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-medium">{source.name}</h3>
                  <Badge variant={source.is_enabled ? 'success' : 'secondary'}>
                    {source.is_enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">{source.base_url}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Last sync: {source.last_sync_at ? formatRelativeTime(source.last_sync_at) : 'Never'}
                  {' • '}Frequency: every {source.scrape_frequency_hours}h
                </p>
              </div>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm">
                  <Play className="w-3.5 h-3.5 mr-1" />
                  Run
                </Button>
                <Button variant="ghost" size="sm">
                  <Activity className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ))}
          <Button variant="outline" className="w-full">
            <Package className="w-4 h-4 mr-2" />
            Add New Source
          </Button>
        </CardContent>
      </Card>

      {/* Recent Scraping Jobs */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Scraping Jobs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {recentJobs.map(job => (
            <div key={job.id} className="flex items-center gap-3 p-3 rounded-lg border border-border">
              <div>
                {job.status === 'completed' && <CheckCircle2 className="w-5 h-5 text-green-600" />}
                {job.status === 'failed' && <AlertCircle className="w-5 h-5 text-red-600" />}
                {job.status === 'running' && <RefreshCw className="w-5 h-5 text-blue-600 animate-spin" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{job.source?.name}</span>
                  <Badge variant={job.status === 'completed' ? 'success' : job.status === 'failed' ? 'error' : 'info'}>
                    {job.status}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Found: {job.products_found} • Added: {job.products_added} • Updated: {job.products_updated}
                  {job.products_errored > 0 && <span className="text-red-600"> • Errors: {job.products_errored}</span>}
                </p>
                {job.error_message && (
                  <p className="text-xs text-red-600 mt-0.5">{job.error_message}</p>
                )}
              </div>
              <span className="text-xs text-muted-foreground shrink-0">
                {formatRelativeTime(job.created_at)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
