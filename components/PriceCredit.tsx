/** The credit myStocks' terms ask for wherever its NSE prices are shown. */
export function PriceCredit({ className = "" }: { className?: string }) {
  return (
    <p className={`text-xs text-muted ${className}`}>
      NSE Kenya:{" "}
      <a href="https://mystocks.africa" target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-text">
        Market data provided by MyStocks Africa
      </a>
    </p>
  );
}
