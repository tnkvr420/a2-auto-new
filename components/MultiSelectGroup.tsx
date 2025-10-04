
import React from 'react';

interface MultiSelectGroupProps<T extends string> {
  label: string;
  options: T[];
  selectedOptions: T[];
  onSelectionChange: (newSelection: T[]) => void;
}

const MultiSelectGroup = <T extends string,>({
  label,
  options,
  selectedOptions,
  onSelectionChange,
}: MultiSelectGroupProps<T>) => {
  const handleToggle = (option: T) => {
    const newSelection = selectedOptions.includes(option)
      ? selectedOptions.filter((item) => item !== option)
      : [...selectedOptions, option];
    onSelectionChange(newSelection);
  };

  return (
    <div>
      <label className="block text-sm font-medium text-gray-300 mb-2">{label}</label>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => handleToggle(option)}
            className={`px-3 py-1.5 text-sm font-medium rounded-full transition-colors duration-200 ${
              selectedOptions.includes(option)
                ? 'bg-indigo-600 text-white ring-2 ring-offset-2 ring-offset-gray-900 ring-indigo-500'
                : 'bg-gray-800/60 text-gray-300 hover:bg-gray-700/80'
            }`}
          >
            {option.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
          </button>
        ))}
      </div>
    </div>
  );
};

export default MultiSelectGroup;
