import React from "react";
import { Toaster } from "react-hot-toast";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import MainMenu from "./components/MainMenu";
import Rules from "./components/Rules";
import { GameContextProvider } from "./context/GameContextProvider";
import GameStarted from "./StartGame";

function App() {
  return (
    <>
      <GameContextProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<MainMenu />} />
            <Route path="/home" element={<MainMenu />} />
            <Route path="/game-started" element={<GameStarted />} />
            <Route path="/rules" element={<Rules />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="bottom-right" />
      </GameContextProvider>
    </>
  );
}

export default App;
