
import React, { useState, useCallback, useEffect } from 'react';
import JSZip from 'jszip';
import type { Angle, Background, Style, Size, FormData, AppState, Plan, Result } from './types';
import { ANGLES, BACKGROUNDS, STYLES, SIZES, DEFAULT_FORM_DATA } from './constants';
import { getPlanSummary, startGenerationProcess } from './services/geminiService';
import MultiSelectGroup from './components/MultiSelectGroup';
import FileUpload from './components/FileUpload';

const LoadingSpinner: React.FC = () => (
    <div className="flex items-center justify-center space-x-2">
        <div className="w-4 h-4 rounded-full animate-pulse bg-indigo-400"></div>
        <div className="w-4 h-4 rounded-full animate-pulse bg-indigo-400" style={{ animationDelay: '0.2s' }}></div>
        <div className="w-4 h-4 rounded-full animate-pulse bg-indigo-400" style={{ animationDelay: '0.4s' }}></div>
    </div>
);

const ImageSkeleton: React.FC = () => (
    <div className="bg-gray-800 rounded-lg overflow-hidden shadow-lg">
        <div className="w-full h-48 bg-gray-700 animate-pulse"></div>
        <div className="p-4 space-y-2">
            <div className="h-4 bg-gray-700 rounded w-3/4 animate-pulse"></div>
            <div className="h-3 bg-gray-700 rounded w-1/2 animate-pulse"></div>
        </div>
    </div>
);


const App: React.FC = () => {
    const [formData, setFormData] = useState<FormData>(DEFAULT_FORM_DATA);
    const [files, setFiles] = useState<File[]>([]);
    const [appState, setAppState] = useState<AppState>('idle');
    const [plan, setPlan] = useState<Plan | null>(null);
    const [summary, setSummary] = useState<string>('');
    const [results, setResults] = useState<Result[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [isZipping, setIsZipping] = useState(false);
    const [previewIndex, setPreviewIndex] = useState<number | null>(null);

    const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { id, value, type } = e.target;
        setFormData(prev => ({ ...prev, [id]: type === 'number' ? parseInt(value) || 0 : value }));
    };

    const handleSelectionChange = <T extends string,>(field: keyof FormData, newSelection: T[]) => {
        setFormData(prev => ({ ...prev, [field]: newSelection }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        if (files.length === 0) {
            setError("Please upload at least one reference image.");
            return;
        }
        if (formData.numberOfOutputs < 1 || formData.numberOfOutputs > 24) {
            setError("Number of outputs must be between 1 and 24.");
            return;
        }

        setAppState('confirming');
        
        const currentPlan: Plan = {
            tenant_id: formData.tenantId,
            stock_id: formData.stockId,
            number_of_outputs: formData.numberOfOutputs,
            angles: formData.angles,
            backgrounds: formData.backgrounds,
            styles: formData.styles,
            sizes: formData.sizes,
            watermark: formData.watermark,
            credits_estimate: formData.numberOfOutputs,
        };
        setPlan(currentPlan);

        const summaryText = await getPlanSummary(currentPlan);
        setSummary(summaryText);
    };

    const handleConfirm = async () => {
        if (!plan) return;
        setAppState('generating');
        setResults([]);
        setError(null);

        const generationResult = await startGenerationProcess(plan, files, (newResult) => {
            setResults(prev => [...prev, newResult]);
        });
        
        if (generationResult.ok) {
            setAppState('done');
        } else {
            setError(generationResult.error || "An error occurred during image generation.");
            setAppState('error');
        }
    };

    const handleReset = () => {
        setFormData(DEFAULT_FORM_DATA);
        setFiles([]);
        setAppState('idle');
        setPlan(null);
        setSummary('');
        setResults([]);
        setError(null);
    };

    const handleDownloadZip = async () => {
        if (!plan || results.length === 0) return;
        setIsZipping(true);
        setError(null);

        try {
            const zip = new JSZip();

            for (const result of results) {
                // cdn_url is a data URL like "data:image/png;base64,..."
                const base64Data = result.cdn_url.split(',')[1];
                const fileExtension = result.cdn_url.match(/data:image\/(.+);/)?.[1] || 'png';
                const fileName = `${plan.stock_id}_${result.angle}_${result.background}.${fileExtension}`;
                zip.file(fileName, base64Data, { base64: true });
            }

            const content = await zip.generateAsync({ type: 'blob' });

            const link = document.createElement('a');
            link.href = URL.createObjectURL(content);
            link.download = `${plan.stock_id}-images.zip`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(link.href);

        } catch (err) {
            console.error("Failed to create zip file", err);
            setError("Could not create the zip file. Please try again.");
        } finally {
            setIsZipping(false);
        }
    };

    const handlePrev = () => {
        if (previewIndex !== null) {
            setPreviewIndex((prevIndex) => 
                prevIndex === 0 ? results.length - 1 : (prevIndex as number) - 1
            );
        }
    };
    
    const handleNext = () => {
        if (previewIndex !== null) {
            setPreviewIndex((prevIndex) => 
                ((prevIndex as number) + 1) % results.length
            );
        }
    };

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (previewIndex === null) return;
    
            if (e.key === 'Escape') {
                setPreviewIndex(null);
            } else if (e.key === 'ArrowRight') {
                handleNext();
            } else if (e.key === 'ArrowLeft') {
                handlePrev();
            }
        };
    
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [previewIndex, results]);
    
    const renderContent = () => {
        switch (appState) {
            case 'confirming':
                return (
                    <div className="bg-gray-800 p-8 rounded-lg shadow-2xl text-center max-w-2xl mx-auto">
                        <h2 className="text-2xl font-bold text-white mb-4">Confirm Your Plan</h2>
                        <p className="text-gray-300 mb-6">{summary || <LoadingSpinner />}</p>
                        <div className="flex justify-center gap-4">
                            <button onClick={() => setAppState('idle')} className="px-6 py-2 rounded-md bg-gray-600 hover:bg-gray-500 text-white font-semibold transition-colors">Back</button>
                            <button onClick={handleConfirm} disabled={!summary} className="px-6 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors disabled:bg-indigo-800 disabled:cursor-not-allowed">
                                Proceed
                            </button>
                        </div>
                    </div>
                );
            case 'generating':
            case 'done':
                const totalImages = plan?.number_of_outputs || results.length;
                const generatedCount = results.length;
                const skeletonsCount = appState === 'generating' && plan ? plan.number_of_outputs - generatedCount : 0;
    
                return (
                    <div className="w-full">
                        <div className="flex justify-between items-center mb-6">
                            <div>
                                <h2 className="text-3xl font-bold text-white">
                                    {appState === 'generating' ? 'Generating Images' : 'Generated Images'}
                                </h2>
                                {appState === 'generating' && totalImages > 0 && (
                                    <p className="text-gray-400 mt-1">
                                        {generatedCount} of {totalImages} completed...
                                    </p>
                                )}
                            </div>
                            
                            {appState === 'done' && (
                                <div className="flex items-center gap-4">
                                    <button
                                        onClick={handleDownloadZip}
                                        className="px-6 py-2 rounded-md bg-green-600 hover:bg-green-500 text-white font-semibold transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed flex items-center gap-2"
                                        disabled={isZipping || results.length === 0}
                                    >
                                        {isZipping ? (
                                            <>
                                                <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                </svg>
                                                Zipping...
                                            </>
                                        ) : (
                                            <>
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                                    <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" />
                                                </svg>
                                                Download All (ZIP)
                                            </>
                                        )}
                                    </button>
                                    <button
                                        onClick={handleReset}
                                        className="px-6 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed"
                                        disabled={isZipping}
                                    >
                                        Start New Job
                                    </button>
                                </div>
                            )}
                        </div>
                        {error && <p className="text-center text-red-500 mb-4">{error}</p>}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                            {results.map((res, index) => (
                                <div
                                    key={index}
                                    className="bg-gray-800 rounded-lg overflow-hidden shadow-lg group cursor-pointer transform hover:-translate-y-1 transition-transform"
                                    onClick={() => setPreviewIndex(index)}
                                >
                                    <div className="relative">
                                        <img src={res.cdn_url} alt={`${res.angle} ${res.background}`} className="w-full h-48 object-cover" />
                                        <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-40 flex items-center justify-center transition-all duration-300">
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-white opacity-0 group-hover:opacity-100 transform scale-50 group-hover:scale-100 transition-all duration-300" viewBox="0 0 20 20" fill="currentColor">
                                                <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
                                                <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
                                            </svg>
                                        </div>
                                    </div>
                                    <div className="p-4">
                                        <p className="text-sm font-semibold text-white capitalize">{res.angle.replace(/_/g, ' ')}</p>
                                        <p className="text-xs text-gray-400 capitalize">{res.background.replace(/_/g, ' ')} - {res.style.replace(/_/g, ' ')}</p>
                                    </div>
                                </div>
                            ))}
                            {skeletonsCount > 0 && Array.from({ length: skeletonsCount }).map((_, index) => (
                                <ImageSkeleton key={`skel-${index}`} />
                            ))}
                        </div>
                    </div>
                );
            case 'error': // Fallthrough to default to show form with error
            default:
                return (
                     <form onSubmit={handleSubmit} className="space-y-8">
                        
                        <div className="p-6 bg-gray-800 rounded-lg shadow-lg">
                            <FileUpload files={files} onFilesChange={setFiles} />
                        </div>

                        <div className="p-6 bg-gray-800 rounded-lg shadow-lg space-y-6">
                            <h3 className="text-lg font-semibold border-b border-gray-700 pb-3">Generation Settings</h3>
                            <div>
                                <label htmlFor="numberOfOutputs" className="block text-sm font-medium text-gray-400 mb-2">Number of Outputs: {formData.numberOfOutputs}</label>
                                <input id="numberOfOutputs" type="range" min="1" max="24" value={formData.numberOfOutputs} onChange={handleFormChange} className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                            </div>
                            <MultiSelectGroup label="Angles" options={ANGLES} selectedOptions={formData.angles} onSelectionChange={(s) => handleSelectionChange('angles', s)} />
                            <MultiSelectGroup label="Backgrounds" options={BACKGROUNDS} selectedOptions={formData.backgrounds} onSelectionChange={(s) => handleSelectionChange('backgrounds', s)} />
                            <MultiSelectGroup label="Styles" options={STYLES} selectedOptions={formData.styles} onSelectionChange={(s) => handleSelectionChange('styles', s)} />
                            <MultiSelectGroup label="Sizes" options={SIZES} selectedOptions={formData.sizes} onSelectionChange={(s) => handleSelectionChange('sizes', s)} />
                        </div>

                        <div>
                            {error && <p className="text-center text-red-500 mb-4">{error}</p>}
                            <button type="submit" className="w-full flex justify-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-indigo-500">
                                Create Generation Plan
                            </button>
                        </div>
                    </form>
                );
        }
    }


    return (
        <div className="min-h-screen bg-gray-900 text-gray-100 font-sans">
            <header className="bg-gray-800/50 backdrop-blur-sm shadow-lg sticky top-0 z-10">
                <div className="max-w-7xl mx-auto py-4 px-4 sm:px-6 lg:px-8">
                    <h1 className="text-3xl font-bold tracking-tight text-white">
                        Auto2Auto <span className="text-indigo-400">TymePro</span>
                    </h1>
                </div>
            </header>
            <main className="max-w-7xl mx-auto py-10 px-4 sm:px-6 lg:px-8">
               {renderContent()}
            </main>
            {previewIndex !== null && (
                <div 
                    className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50 transition-opacity duration-300 animate-fade-in"
                    onClick={() => setPreviewIndex(null)}
                    style={{ animation: 'fadeIn 0.2s ease-out' }}
                >
                    <div 
                        className="relative bg-gray-900 p-4 rounded-lg shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col gap-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <img 
                            src={results[previewIndex].cdn_url} 
                            alt="Preview" 
                            className="w-full h-auto object-contain max-h-[calc(90vh-100px)]" 
                        />
                        <div className="text-center text-white">
                            <p className="text-lg font-semibold capitalize">{results[previewIndex].angle.replace(/_/g, ' ')}</p>
                            <p className="text-sm text-gray-400 capitalize">{results[previewIndex].background.replace(/_/g, ' ')} - {results[previewIndex].style.replace(/_/g, ' ')}</p>
                        </div>
                    </div>

                    <button
                        onClick={() => setPreviewIndex(null)}
                        className="absolute top-4 right-4 text-white bg-black bg-opacity-50 rounded-full p-2 hover:bg-opacity-75 transition-colors"
                        aria-label="Close preview"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>

                    <button
                        onClick={(e) => { e.stopPropagation(); handlePrev(); }}
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-white bg-black bg-opacity-50 rounded-full p-2 hover:bg-opacity-75 transition-colors"
                        aria-label="Previous image"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
                    </button>

                    <button
                        onClick={(e) => { e.stopPropagation(); handleNext(); }}
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-white bg-black bg-opacity-50 rounded-full p-2 hover:bg-opacity-75 transition-colors"
                        aria-label="Next image"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
                    </button>
                </div>
            )}
            <style>{`
                @keyframes fadeIn {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                .animate-fade-in {
                    animation: fadeIn 0.2s ease-out;
                }
            `}</style>
        </div>
    );
};

export default App;
