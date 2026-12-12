import { render, screen } from "@testing-library/react";
import App from "./App";

test("the main menu renders with the online option", () => {
  render(<App />);
  expect(screen.getByText(/play online/i)).toBeInTheDocument();
});
