import React, { useState, useCallback, useEffect } from 'react';
import JSZip from 'jszip';
import type { FormData, AppState, Plan, Result, Background, Style } from './types';
import { ANGLES, BACKGROUNDS, STYLES, SIZES, DEFAULT_FORM_DATA } from './constants';
import { startGenerationProcess, regenerateImage, regenerateMultiple } from './services/geminiService';
import MultiSelectGroup from './components/MultiSelectGroup';
import FileUpload from './components/FileUpload';
import Survey from './components/Survey';
import VideoGenerator from './components/VideoGenerator';

const LoadingSpinner: React.FC = () => (
    <div className="flex items-center justify-center space-x-2">
        <div className="w-4 h-4 rounded-full animate-pulse bg-indigo-400"></div>
        <div className="w-4 h-4 rounded-full animate-pulse bg-indigo-400" style={{ animationDelay: '0.2s' }}></div>
        <div className="w-4 h-4 rounded-full animate-pulse bg-indigo-400" style={{ animationDelay: '0.4s' }}></div>
    </div>
);

const ImageSkeleton: React.FC = () => (
    <div className="bg-gray-900/70 backdrop-blur-md rounded-lg overflow-hidden shadow-lg border border-white/10">
        <div className="w-full h-48 bg-white/5 animate-pulse"></div>
        <div className="p-4 space-y-2">
            <div className="h-4 bg-white/10 rounded w-3/4 animate-pulse"></div>
            <div className="h-3 bg-white/10 rounded w-1/2 animate-pulse"></div>
        </div>
    </div>
);


const App: React.FC = () => {
    const [formData, setFormData] = useState<FormData>(DEFAULT_FORM_DATA);
    const [files, setFiles] = useState<File[]>([]);
    const [appState, setAppState] = useState<AppState>('idle');
    const [plan, setPlan] = useState<Plan | null>(null);
    const [results, setResults] = useState<Result[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [isZipping, setIsZipping] = useState(false);
    const [previewIndex, setPreviewIndex] = useState<number | null>(null);
    const [showSurvey, setShowSurvey] = useState(false);

    // State for bulk editing
    const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
    const [bulkEditBackground, setBulkEditBackground] = useState<Background | ''>('');
    const [bulkEditStyle, setBulkEditStyle] = useState<Style | ''>('');
    const [isBulkEditing, setIsBulkEditing] = useState(false);
    
    // State for "Generate More Like This"
    const [generatingMoreIds, setGeneratingMoreIds] = useState<string[]>([]);
    const [generatingMoreModalSourceId, setGeneratingMoreModalSourceId] = useState<string | null>(null);
    const [generateMoreQuantity, setGenerateMoreQuantity] = useState(3);


    // State for page routing
    const [currentPage, setCurrentPage] = useState<'images' | 'videos'>('images');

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

        setAppState('generating');
        setResults([]);
        setShowSurvey(true);

        const generationResult = await startGenerationProcess(currentPlan, files, (newResult) => {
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
        setResults([]);
        setError(null);
        setSelectedIndices([]);
        setShowSurvey(false);
        setCurrentPage('images');
    };
    
    const handleSurveySubmit = (data: { timeConsumingPart: string; automationIdeas: string; }) => {
        console.log("Survey submitted:", data);
        // In a real app, this would be sent to a server.
        // The component will dismiss itself after showing a thank you message.
    };

    const handleSurveyDismiss = () => {
        setShowSurvey(false);
    };

    const handleDownloadZip = async () => {
        if (!plan || results.length === 0) return;
        setIsZipping(true);
        setError(null);

        try {
            const zip = new JSZip();
            const imagesToZip = selectedIndices.length > 0 ? selectedIndices.map(i => results[i]) : results;

            for (const result of imagesToZip) {
                const base64Data = result.cdn_url.split(',')[1];
                const fileExtension = result.cdn_url.match(/data:image\/(.+);/)?.[1] || 'png';
                const fileName = `${plan.stock_id}_${result.angle}_${result.background}.${fileExtension}`;
                zip.file(fileName, base64Data, { base64: true });
            }

            const content = await zip.generateAsync({ type: 'blob' });

            const link = document.createElement('a');
            link.href = URL.createObjectURL(content);
            link.download = `${plan.stock_id}-${imagesToZip.length}-images.zip`;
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

    const handleToggleSelection = (index: number) => {
        setSelectedIndices(prev =>
            prev.includes(index)
                ? prev.filter(i => i !== index)
                : [...prev, index]
        );
    };

    const handleDeselectAll = () => {
        setSelectedIndices([]);
    };
    
    const handleApplyBulkEdit = async () => {
        if ((!bulkEditBackground && !bulkEditStyle) || selectedIndices.length === 0 || isBulkEditing) {
            return;
        }
        setIsBulkEditing(true);
        setError(null);
    
        setResults(current => current.map((res, i) => 
            selectedIndices.includes(i) ? { ...res, isRegenerating: true } : res
        ));
    
        const regenerationPromises = selectedIndices.map(index => {
            const originalResult = results[index];
            const newConfig = { 
                background: bulkEditBackground || undefined, 
                style: bulkEditStyle || undefined 
            };
            return regenerateImage(originalResult, newConfig, files, formData.watermark)
                .then(newResult => ({ index, newResult }));
        });
    
        try {
            const updatedResults = await Promise.all(regenerationPromises);
    
            setResults(currentResults => {
                const newResults = [...currentResults];
                updatedResults.forEach(({ index, newResult }) => {
                    if (newResult) {
                        newResults[index] = newResult;
                    } else {
                        newResults[index] = { ...newResults[index], isRegenerating: false };
                    }
                });
                return newResults;
            });
        } catch (err) {
            console.error("Bulk edit failed", err);
            setError("An error occurred during bulk editing. Some images may not have been updated.");
            setResults(current => current.map(res => 
                res.isRegenerating ? { ...res, isRegenerating: false } : res
            ));
        } finally {
            setIsBulkEditing(false);
            setSelectedIndices([]);
            setBulkEditBackground('');
            setBulkEditStyle('');
        }
    };

    const handleConfirmGenerateMore = async () => {
        if (!generatingMoreModalSourceId) return;

        const sourceId = generatingMoreModalSourceId;
        setGeneratingMoreModalSourceId(null); // Close modal
        setGeneratingMoreIds(prev => [...prev, sourceId]);
        setError(null);

        const sourceIndex = results.findIndex(r => r.id === sourceId);
        if (sourceIndex === -1) {
            console.error("Source image for regeneration not found.");
            setGeneratingMoreIds(prev => prev.filter(id => id !== sourceId));
            return;
        }
        const baseResult = results[sourceIndex];

        // Get available angles, excluding the current one
        const availableAngles = ANGLES.filter(a => a !== baseResult.angle);
        
        // Shuffle and pick
        const shuffledAngles = availableAngles.sort(() => 0.5 - Math.random());
        const anglesToGenerate = shuffledAngles.slice(0, generateMoreQuantity);

        if (anglesToGenerate.length === 0) {
            setError("No other angles available to generate from.");
            setGeneratingMoreIds(prev => prev.filter(id => id !== sourceId));
            return;
        }

        await regenerateMultiple(baseResult, anglesToGenerate, files, formData.watermark, (newResult) => {
            setResults(currentResults => {
                const insertAtIndex = currentResults.findIndex(r => r.id === sourceId) + 1;
                const newResults = [...currentResults];
                // Avoid inserting duplicates if the callback is somehow fired multiple times for the same result
                if (!newResults.some(r => r.id === newResult.id)) {
                    newResults.splice(insertAtIndex, 0, newResult);
                }
                return newResults;
            });
        });

        setGeneratingMoreIds(prev => prev.filter(id => id !== sourceId));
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
    
    const renderImageUI = () => {
        switch (appState) {
            case 'generating':
            case 'done':
                const totalImages = plan?.number_of_outputs || results.length;
                const generatedCount = results.length;
                const skeletonsCount = appState === 'generating' && plan ? plan.number_of_outputs - generatedCount : 0;
    
                return (
                    <div className="w-full">
                        {appState === 'generating' && showSurvey && (
                            <Survey onSubmit={handleSurveySubmit} onDismiss={handleSurveyDismiss} />
                        )}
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
                                        onClick={() => setCurrentPage('videos')}
                                        className="px-6 py-2 rounded-md bg-purple-600 hover:bg-purple-500 text-white font-semibold transition-colors flex items-center gap-2"
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                                            <path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zM14.553 7.106A1 1 0 0014 8v4a1 1 0 001.553.832l3-2a1 1 0 000-1.664l-3-2z" />
                                        </svg>
                                        Generate Video
                                    </button>
                                    <button
                                        onClick={handleDownloadZip}
                                        className="px-6 py-2 rounded-md bg-green-600 hover:bg-green-500 text-white font-semibold transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed flex items-center gap-2"
                                        disabled={isZipping || results.length === 0}
                                    >
                                        {isZipping ? (
                                            <>
                                                <svg className="animate-spin -ml-1 mr-2 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                                Zipping...
                                            </>
                                        ) : (
                                            <>
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                                                {`Download ${selectedIndices.length > 0 ? `(${selectedIndices.length}) ` : ''}All (ZIP)`}
                                            </>
                                        )}
                                    </button>
                                    <button
                                        onClick={handleReset}
                                        className="px-6 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed"
                                        disabled={isZipping || isBulkEditing}
                                    >
                                        Start New Job
                                    </button>
                                </div>
                            )}
                        </div>
                        {error && <p className="text-center text-red-500 mb-4">{error}</p>}
                        
                        {appState === 'done' && selectedIndices.length > 0 && (
                             <div className="bg-gray-950/80 backdrop-blur-md p-4 rounded-lg shadow-lg mb-6 sticky top-[80px] z-20 flex items-center justify-between gap-4 border border-white/20">
                                <div className="flex items-center gap-4">
                                    <span className="font-semibold text-white">{selectedIndices.length} image{selectedIndices.length > 1 ? 's' : ''} selected</span>
                                    <button onClick={handleDeselectAll} className="text-sm text-indigo-400 hover:text-indigo-300">Deselect All</button>
                                </div>
                                <div className="flex items-center gap-4">
                                    <select value={bulkEditBackground} onChange={(e) => setBulkEditBackground(e.target.value as Background | '')} className="bg-gray-800/80 border-gray-700 rounded-md py-1.5 px-3 text-white focus:ring-indigo-500 focus:border-indigo-500 text-sm">
                                        <option value="">Change Background</option>
                                        {BACKGROUNDS.map(bg => <option key={bg} value={bg}>{bg.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}</option>)}
                                    </select>
                                    <select value={bulkEditStyle} onChange={(e) => setBulkEditStyle(e.target.value as Style | '')} className="bg-gray-800/80 border-gray-700 rounded-md py-1.5 px-3 text-white focus:ring-indigo-500 focus:border-indigo-500 text-sm">
                                        <option value="">Change Style</option>
                                        {STYLES.map(s => <option key={s} value={s}>{s.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}</option>)}
                                    </select>
                                    <button onClick={handleApplyBulkEdit} disabled={(!bulkEditBackground && !bulkEditStyle) || isBulkEditing} className="px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed flex items-center">
                                        {isBulkEditing && <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                                        {isBulkEditing ? 'Applying...' : 'Apply Changes'}
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                            {results.map((res, index) => (
                                <div
                                    key={res.id || index}
                                    className={`bg-gray-900/70 backdrop-blur-md rounded-lg overflow-hidden shadow-lg group cursor-pointer transform hover:-translate-y-1 transition-transform relative border border-white/10 ${selectedIndices.includes(index) ? 'ring-2 ring-indigo-500' : ''}`}
                                    onClick={() => appState === 'done' && handleToggleSelection(index)}
                                >
                                    {(res.isRegenerating || generatingMoreIds.includes(res.id!)) && (
                                        <div className="absolute inset-0 bg-black bg-opacity-70 flex flex-col items-center justify-center z-10 rounded-lg">
                                            <LoadingSpinner />
                                            <p className="text-sm text-gray-300 mt-2">{res.isRegenerating ? 'Regenerating...' : 'Generating...'}</p>
                                        </div>
                                    )}
                                    <div className="relative">
                                        <img src={res.cdn_url} alt={`${res.angle} ${res.background}`} className="w-full h-48 object-cover" />
                                        <div 
                                            onClick={(e) => { e.stopPropagation(); setPreviewIndex(index); }}
                                            className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-40 flex items-center justify-center transition-all duration-300"
                                        >
                                            <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-white opacity-0 group-hover:opacity-100 transform scale-50 group-hover:scale-100 transition-all duration-300" viewBox="0 0 20 20" fill="currentColor">
                                                <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
                                                <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
                                            </svg>
                                        </div>
                                    </div>
                                    <div className="p-4 flex items-center justify-between gap-2">
                                        <div>
                                            <p className="text-sm font-semibold text-white capitalize">{res.angle.replace(/_/g, ' ')}</p>
                                            <p className="text-xs text-gray-400 capitalize">{res.background.replace(/_/g, ' ')} - {res.style.replace(/_/g, ' ')}</p>
                                        </div>
                                        {appState === 'done' && (
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (res.id) {
                                                        setGeneratingMoreModalSourceId(res.id);
                                                        setGenerateMoreQuantity(3); // Reset to default
                                                    }
                                                }}
                                                disabled={!res.id || generatingMoreIds.includes(res.id!) || res.isRegenerating}
                                                className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 rounded-md hover:bg-indigo-500 transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed"
                                                title="Generate another image with the same settings"
                                            >
                                                 <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                                   <path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" />
                                                </svg>
                                                <span className="hidden sm:inline">More</span>
                                            </button>
                                        )}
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
                     <form onSubmit={handleSubmit} className="space-y-8 max-w-3xl mx-auto">
                        
                        <div className="p-6 bg-gray-900/70 backdrop-blur-md border border-white/10 rounded-lg shadow-lg">
                            <FileUpload files={files} onFilesChange={setFiles} />
                        </div>

                        <div className="p-6 bg-gray-900/70 backdrop-blur-md border border-white/10 rounded-lg shadow-lg space-y-6">
                            <h3 className="text-lg font-semibold border-b border-gray-700 pb-3 text-white">Generation Settings</h3>
                            <div>
                                <label htmlFor="numberOfOutputs" className="block text-sm font-medium text-gray-300 mb-2">Number of Outputs: {formData.numberOfOutputs}</label>
                                <input id="numberOfOutputs" type="range" min="1" max="24" value={formData.numberOfOutputs} onChange={handleFormChange} className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-indigo-500" />
                            </div>
                            <MultiSelectGroup label="Angles" options={ANGLES} selectedOptions={formData.angles} onSelectionChange={(s) => handleSelectionChange('angles', s)} />
                            <MultiSelectGroup label="Backgrounds" options={BACKGROUNDS} selectedOptions={formData.backgrounds} onSelectionChange={(s) => handleSelectionChange('backgrounds', s)} />
                            <MultiSelectGroup label="Styles" options={STYLES} selectedOptions={formData.styles} onSelectionChange={(s) => handleSelectionChange('styles', s)} />
                            <MultiSelectGroup label="Sizes" options={SIZES} selectedOptions={formData.sizes} onSelectionChange={(s) => handleSelectionChange('sizes', s)} />
                        </div>

                        <div>
                            {error && <p className="text-center text-red-500 mb-4">{error}</p>}
                            <button type="submit" className="w-full flex justify-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-indigo-500">
                                Generate Images
                            </button>
                        </div>
                    </form>
                );
        }
    }


    return (
        <div className="min-h-screen">
            <header className="bg-black/30 backdrop-blur-lg shadow-lg sticky top-0 z-30 border-b border-white/10">
                <div className="max-w-7xl mx-auto py-4 px-4 sm:px-6 lg:px-8">
                    <h1 className="text-3xl font-bold tracking-tight text-white">
                        A2 Auto
                    </h1>
                </div>
            </header>
            <main className="max-w-7xl mx-auto py-10 px-4 sm:px-6 lg:px-8">
               {currentPage === 'images' ? renderImageUI() : <VideoGenerator images={results} stockId={formData.stockId} onBack={() => setCurrentPage('images')} />}
            </main>
            {previewIndex !== null && (
                <div 
                    className="fixed inset-0 bg-black bg-opacity-80 flex items-center justify-center z-50 transition-opacity duration-300 animate-fade-in"
                    onClick={() => setPreviewIndex(null)}
                    style={{ animation: 'fadeIn 0.2s ease-out' }}
                >
                    <div 
                        className="relative bg-black/50 backdrop-blur-xl p-4 rounded-lg shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col gap-4 border border-white/20"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <img 
                            src={results[previewIndex].cdn_url} 
                            alt="Preview" 
                            className="w-full h-auto object-contain max-h-[calc(90vh-100px)] rounded" 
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
            {generatingMoreModalSourceId && (
                <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50 animate-fade-in">
                    <div className="bg-gray-900/80 backdrop-blur-lg p-6 rounded-lg shadow-2xl w-full max-w-md border border-white/10 space-y-4">
                        <h3 className="text-xl font-semibold text-white">Generate More Like This</h3>
                        <p className="text-sm text-gray-400">Generate new images with the same style and background, but at different camera angles.</p>
                        <div>
                            <label htmlFor="quantity" className="block text-sm font-medium text-gray-300 mb-2">Number of new images (1-{ANGLES.length - 1})</label>
                            <input
                                type="number"
                                id="quantity"
                                value={generateMoreQuantity}
                                onChange={(e) => setGenerateMoreQuantity(Math.max(1, Math.min(ANGLES.length - 1, parseInt(e.target.value, 10) || 1)))}
                                className="block w-full bg-gray-800/60 border-gray-700 rounded-md shadow-sm py-2 px-3 text-white placeholder-gray-500 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                            />
                        </div>
                        <div className="flex justify-end gap-4 pt-4">
                            <button onClick={() => setGeneratingMoreModalSourceId(null)} className="px-4 py-2 rounded-md bg-gray-600 hover:bg-gray-500 text-white font-semibold transition-colors">Cancel</button>
                            <button onClick={handleConfirmGenerateMore} className="px-4 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors">Generate</button>
                        </div>
                    </div>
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