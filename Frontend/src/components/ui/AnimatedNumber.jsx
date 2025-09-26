import { useState, useEffect } from "react";

const AnimatedNumber = ({ value }) => {
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    let start = 0;
    const duration = 1000; 
    const increment = Math.ceil(value / 100); 

    const interval = setInterval(() => {
      start += increment;
      if (start >= value) {
        start = value;
        clearInterval(interval);
      }
      setDisplayValue(start);
    }, duration / 100); 
    return () => clearInterval(interval);
  }, [value]);

  return <div className="text-3xl font-bold">{displayValue}</div>;
};
export default AnimatedNumber;