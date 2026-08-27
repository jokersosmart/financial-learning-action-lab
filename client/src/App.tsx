import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import StrategyWorkbench from "./pages/StrategyWorkbench";
import ContributionWorkbench from "./pages/ContributionWorkbench";
import AdvisorWorkbench from "./pages/AdvisorWorkbench";
import SelectionWorkbench from "./pages/SelectionWorkbench";
import KnowledgeHub from "./pages/KnowledgeHub";

function Router() {
  // make sure to consider if you need authentication for certain routes
  return (
    <Switch>
      <Route path={"/"} component={Home} />
      <Route path={"/strategy"} component={StrategyWorkbench} />
      <Route path={"/contributions"} component={ContributionWorkbench} />
      <Route path={"/advisor"} component={AdvisorWorkbench} />
      <Route path={"/selection"} component={SelectionWorkbench} />
      <Route path={"/knowledge"} component={KnowledgeHub} />
      <Route path={"/404"} component={NotFound} />
      {/* Final fallback route */}
      <Route component={NotFound} />
    </Switch>
  );
}

// NOTE: About Theme
// - First choose a default theme according to your design style (dark or light bg), than change color palette in index.css
//   to keep consistent foreground/background color across components
// - If you want to make theme switchable, pass `switchable` ThemeProvider and use `useTheme` hook

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider
        defaultTheme="light"
        // switchable
      >
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
