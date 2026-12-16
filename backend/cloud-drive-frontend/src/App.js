import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";

import Home from "./Home";
import SharePage from "./SharePage";
import { AuthGate } from "./auth";

function App() {
  return (
    <Router>
      <Routes>
        {/* The drive requires a login; share links stay public */}
        <Route path="/" element={<AuthGate><Home /></AuthGate>} />
        <Route path="/share/:id" element={<SharePage />} />
      </Routes>
    </Router>
  );
}

export default App;
