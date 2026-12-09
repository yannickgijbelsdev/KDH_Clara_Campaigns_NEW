import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import ClaraToaster from "@/components/ClaraToaster";
import AppLoadingScreen from "@/components/AppLoadingScreen";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import TopLoadingBar from "@/components/TopLoadingBar";
import Login from "@/pages/Login";
import Dashboard from "@/pages/Dashboard";
import Campaigns from "@/pages/Campaigns";
import Builder from "@/pages/Builder";
import Contacts from "@/pages/Contacts";
import Branding from "@/pages/Branding";
import ApiAccess from "@/pages/ApiAccess";
import Plans from "@/pages/Plans";
import SubscribePage from "@/pages/SubscribePage";
import Integrations from "@/pages/Integrations";
import Settings from "@/pages/Settings";
import Analytics from "@/pages/Analytics";
import AnalyticsDashboard from "@/pages/AnalyticsDashboard";
import Admin from "@/pages/Admin";
import ResetPassword from "@/pages/ResetPassword";
import QrCodes, { QrCodeDetail } from "@/pages/QrCodes";

function Protected({ children }) {
  const { user, ready } = useAuth();
  if (!ready || user === null) {
    return <AppLoadingScreen />;
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function PublicOnly({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return <AppLoadingScreen />;
  if (user) return <Navigate to="/dashboard" replace />;
  return children;
}

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <AuthProvider>
          <ConfirmProvider>
            <TopLoadingBar />
          <ClaraToaster />
          <Routes>
            <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
            <Route path="/campaigns" element={<Protected><Campaigns /></Protected>} />
            <Route path="/analytics" element={<Protected><AnalyticsDashboard /></Protected>} />
            <Route path="/campaigns/new" element={<Protected><Builder /></Protected>} />
            <Route path="/campaigns/:id" element={<Protected><Builder /></Protected>} />
            <Route path="/campaigns/:id/analytics" element={<Protected><Analytics /></Protected>} />
            <Route path="/qr" element={<Protected><QrCodes /></Protected>} />
            <Route path="/qr/:id" element={<Protected><QrCodeDetail /></Protected>} />
            <Route path="/contacts" element={<Protected><Contacts /></Protected>} />
            <Route path="/branding" element={<Protected><Branding /></Protected>} />
            <Route path="/developers" element={<Protected><ApiAccess /></Protected>} />
            <Route path="/plans" element={<Protected><Plans /></Protected>} />
            <Route path="/subscribe/:apiKey" element={<SubscribePage />} />
            <Route path="/integrations" element={<Protected><Integrations /></Protected>} />
            <Route path="/settings" element={<Protected><Settings /></Protected>} />
            <Route path="/admin" element={<Protected><Admin /></Protected>} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
          </ConfirmProvider>
        </AuthProvider>
      </BrowserRouter>
    </div>
  );
}

export default App;
