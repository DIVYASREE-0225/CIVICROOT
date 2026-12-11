import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { WorkspaceLayout } from './layouts/WorkspaceLayout';
import { OverviewPage } from './pages/OverviewPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { InvestigationsPage } from './pages/InvestigationsPage';
import { GraphExplorerPage } from './pages/GraphExplorerPage';
import { MapPage } from './pages/MapPage';
import { WorkOrdersPage } from './pages/WorkOrdersPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<WorkspaceLayout />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/complaints" element={<ComplaintsPage />} />
          <Route path="/investigations" element={<InvestigationsPage />} />
          <Route path="/graph" element={<GraphExplorerPage />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/work-orders" element={<WorkOrdersPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
