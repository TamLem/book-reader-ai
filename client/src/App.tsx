import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import Reader from "./pages/Reader";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/reader/:bookId" component={Reader} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster
            position="top-right"
            toastOptions={{
              style: {
                fontFamily: "DM Sans, system-ui, sans-serif",
                fontSize: "0.875rem",
                background: "oklch(99% 0.008 85)",
                color: "oklch(14% 0.010 50)",
                border: "1px solid oklch(88% 0.022 75)",
              },
            }}
          />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
