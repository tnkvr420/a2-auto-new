
import React, { useState } from 'react';

interface WorkflowFeedback {
  timeConsumingPart: string;
  automationIdeas: string;
}

interface SurveyProps {
  onSubmit: (data: WorkflowFeedback) => void;
  onDismiss: () => void;
}

const timeConsumingOptions = [
    "Finding good locations",
    "Photo editing/retouching",
    "Managing photo sets",
    "Weather dependency",
    "Other"
];

const Survey: React.FC<SurveyProps> = ({ onSubmit, onDismiss }) => {
  const [timeConsumingPart, setTimeConsumingPart] = useState('');
  const [automationIdeas, setAutomationIdeas] = useState('');
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!timeConsumingPart) {
      alert("Please select the most time-consuming part of your process.");
      return;
    }
    onSubmit({ timeConsumingPart, automationIdeas });
    setIsSubmitted(true);
    setTimeout(onDismiss, 2500); // Hide after showing thank you message
  };
  
  if (isSubmitted) {
    return (
        <div className="fixed bottom-10 right-10 w-full max-w-sm bg-gray-900/80 backdrop-blur-lg rounded-lg shadow-2xl p-6 border border-white/10 z-50 animate-fade-in">
            <div className="text-center">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 text-green-400 mx-auto mb-4" viewBox="0 0 20 20" fill="currentColor">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                </svg>
                <h3 className="text-lg font-semibold text-white">Thank you!</h3>
                <p className="text-gray-400">Your feedback helps us improve.</p>
            </div>
        </div>
    );
  }

  return (
    <div className="fixed bottom-10 right-10 w-full max-w-sm bg-gray-900/80 backdrop-blur-lg rounded-lg shadow-2xl p-6 border border-white/10 z-50 animate-fade-in">
      <button onClick={onDismiss} className="absolute top-3 right-3 text-gray-500 hover:text-gray-300" aria-label="Dismiss survey">
         <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
      </button>
      <form onSubmit={handleSubmit} className="space-y-4">
        <h3 className="text-lg font-semibold text-white">While you wait...</h3>
        <p className="text-sm text-gray-400">Help us understand your needs!</p>
        
        <div>
            <label className="block text-sm font-medium text-gray-300 mb-2">What's the most time-consuming part of your current photo process?</label>
            <div className="space-y-2">
                {timeConsumingOptions.map(option => (
                    <label key={option} className="flex items-center text-sm text-gray-300">
                        <input
                            type="radio"
                            name="time-consuming-part"
                            value={option}
                            checked={timeConsumingPart === option}
                            onChange={(e) => setTimeConsumingPart(e.target.value)}
                            className="h-4 w-4 text-indigo-600 border-gray-600 bg-gray-800/60 focus:ring-indigo-500"
                        />
                        <span className="ml-3">{option}</span>
                    </label>
                ))}
            </div>
        </div>
        
        <div>
            <label htmlFor="automationIdeas" className="block text-sm font-medium text-gray-300 mb-1">
                What other tasks in your workflow would you love to see automated?
            </label>
            <textarea
                id="automationIdeas"
                name="automationIdeas"
                value={automationIdeas}
                onChange={(e) => setAutomationIdeas(e.target.value)}
                rows={3}
                placeholder="e.g., Video generation, social media posts..."
                className="block w-full bg-gray-800/60 border-gray-700 rounded-md shadow-sm py-2 px-3 text-white placeholder-gray-500 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
            />
        </div>

        <button type="submit" className="w-full flex justify-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-indigo-500">
            Submit Feedback
        </button>
      </form>
    </div>
  );
};

export default Survey;
