import React, { useState, useEffect, useRef } from 'react';
import type { Result, MusicTrack } from '../types';
import { generateVideo, suggestVideoPrompt, validateAndImprovePrompt } from '../services/geminiService';
import { MUSIC_TRACKS, PRELOADED_PROMPTS } from '../constants';

interface VideoGeneratorProps {
    images: Result[];
    stockId: string;
    onBack: () => void;
}

const FramePreview: React.FC<{
    title: string;
    image: Result | null;
    isActive: boolean;
    onClear?: () => void;
    children: React.ReactNode;
}> = ({ title, image, isActive, onClear, children }) => (
    <div className="flex flex-col items-center">
         <h4 className="text-sm font-semibold text-center text-gray-300 mb-2">{title}</h4>
         <div className={`relative p-2 rounded-lg border-2 transition-all duration-200 w-full h-32 flex items-center justify-center text-center ${isActive ? 'border-indigo-500 bg-indigo-900/30 ring-2 ring-indigo-500/50' : 'border-gray-600 bg-gray-900/50'}`}>
            {image ? (
                <>
                    <img src={image.cdn_url} alt={title} className="absolute inset-0 w-full h-full object-cover rounded-md" />
                    <div className="absolute inset-0 bg-black/50 rounded-md"></div>
                    {onClear && (
                         <button 
                            onClick={(e) => { e.stopPropagation(); onClear(); }}
                            className="absolute top-2 right-2 z-10 p-1 bg-red-600/80 hover:bg-red-500 rounded-full text-white"
                            aria-label={`Clear ${title}`}
                         >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                        </button>
                    )}
                </>
            ) : (
                children
            )}
         </div>
    </div>
);


const VideoGenerator: React.FC<VideoGeneratorProps> = ({ images, stockId, onBack }) => {
    const [startImage, setStartImage] = useState<Result | null>(null);
    const [endImage, setEndImage] = useState<Result | null>(null);
    const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

    const [prompt, setPrompt] = useState('');
    const [scenePrompt, setScenePrompt] = useState('');
    const [selectedTrack, setSelectedTrack] = useState<MusicTrack>(MUSIC_TRACKS[0]);
    const [videoUrl, setVideoUrl] = useState<string | null>(null);
    
    const [isGenerating, setIsGenerating] = useState(false);
    const [isSuggestingPrompt, setIsSuggestingPrompt] = useState(false);
    const [isValidating, setIsValidating] = useState(false);
    
    const [generationStatus, setGenerationStatus] = useState('');
    const [error, setError] = useState<string | null>(null);

    const [promptValidationResult, setPromptValidationResult] = useState<{
        show: boolean;
        passes: boolean;
        original: string;
        improved: string;
    }>({ show: false, passes: true, original: '', improved: '' });


    const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

    const getParts = (url: string) => {
        const match = url.match(/data:(.*);base64,(.*)/);
        if (!match || match.length < 3) throw new Error("Invalid image data URL format.");
        return { mimeType: match[1], base64: match[2] };
    };

    const handleImageSelect = (image: Result) => {
        if (currentStep === 1) {
            setStartImage(image);
            setCurrentStep(2);
        } else if (currentStep === 2) {
            if (startImage?.id === image.id) return;
            setEndImage(image);
            setCurrentStep(3);
        }
    };
    
    const handleSkipToEnd = () => {
        setEndImage(null);
        setCurrentStep(3);
    };

    const handleClearSelection = (target: 'start' | 'end') => {
        if (target === 'start') {
            setStartImage(null);
            setEndImage(null);
            setPrompt('');
            setScenePrompt('');
            setCurrentStep(1);
        } else {
            setEndImage(null);
            setCurrentStep(2);
        }
    };

    const handleSuggestPrompt = async () => {
        if (!startImage) {
            setError("Please select a starting image first.");
            return;
        }
        setIsSuggestingPrompt(true);
        setError(null);
        try {
            const startImageData = getParts(startImage.cdn_url);
            const endImageData = endImage ? getParts(endImage.cdn_url) : null;

            const suggestion = await suggestVideoPrompt(startImageData, endImageData);
            setPrompt(suggestion);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to suggest a prompt.");
        } finally {
            setIsSuggestingPrompt(false);
        }
    };

    const mergeAudioAndVideo = (videoBlob: Blob, audioUrl: string): Promise<Blob> => {
        return new Promise((resolve, reject) => {
            try {
                setGenerationStatus('Merging audio...');
                const videoElement = document.createElement('video');
                const videoUrl = URL.createObjectURL(videoBlob);
                videoElement.src = videoUrl;
                videoElement.muted = true;
    
                const audioContext = new AudioContext();
                const audioDestination = audioContext.createMediaStreamDestination();
    
                fetch(audioUrl)
                    .then(response => response.arrayBuffer())
                    .then(buffer => audioContext.decodeAudioData(buffer))
                    .then(decodedData => {
                        const source = audioContext.createBufferSource();
                        source.buffer = decodedData;
                        source.connect(audioDestination);
                        source.start(0);
    
                        const videoStream = (videoElement as any).captureStream();
                        const audioTrack = audioDestination.stream.getAudioTracks()[0];
                        const combinedStream = new MediaStream([videoStream.getVideoTracks()[0], audioTrack]);
    
                        const recorder = new MediaRecorder(combinedStream, { mimeType: 'video/webm' });
                        const chunks: Blob[] = [];
    
                        recorder.ondataavailable = (event) => {
                            if (event.data.size > 0) {
                                chunks.push(event.data);
                            }
                        };
    
                        recorder.onstop = () => {
                            const mergedBlob = new Blob(chunks, { type: 'video/webm' });
                            URL.revokeObjectURL(videoUrl);
                            audioContext.close();
                            resolve(mergedBlob);
                        };
    
                        videoElement.onended = () => {
                            recorder.stop();
                        };
                        
                        videoElement.oncanplay = () => {
                            videoElement.play();
                            recorder.start();
                        }

                        videoElement.onerror = (e) => reject(new Error("Video element error during merging."));

                    }).catch(err => reject(err));
    
            } catch (err) {
                reject(err);
            }
        });
    };
    
    const handleCreativeDirectorCheck = async () => {
        const fullPrompt = [prompt, scenePrompt].filter(Boolean).join('. ');
        if (!startImage || !fullPrompt) {
            setError('Please select a starting image and enter a prompt.');
            return;
        }
        setIsValidating(true);
        setError(null);
        try {
            const result = await validateAndImprovePrompt(fullPrompt);
            if (result.passes) {
                startGeneration(result.improvedPrompt);
            } else {
                setPromptValidationResult({
                    show: true,
                    passes: false,
                    original: fullPrompt,
                    improved: result.improvedPrompt,
                });
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to validate prompt. Starting with original.");
            startGeneration(fullPrompt); // Proceed with original on validation error
        } finally {
            setIsValidating(false);
        }
    };

    const startGeneration = async (promptToUse: string) => {
        if (!startImage) return; // Should not happen

        setPromptValidationResult({ ...promptValidationResult, show: false });
        setIsGenerating(true);
        setError(null);
        setVideoUrl(null);

        try {
            const startImageData = getParts(startImage.cdn_url);
            
            const downloadLink = await generateVideo(promptToUse, startImageData, setGenerationStatus);
            
            if (downloadLink) {
                const response = await fetch(`${downloadLink}&key=${process.env.API_KEY}`);
                if (!response.ok) {
                    throw new Error(`Failed to fetch video: ${response.statusText}`);
                }
                const videoBlob = await response.blob();
                let finalBlob = videoBlob;

                if (selectedTrack.url) {
                    try {
                        finalBlob = await mergeAudioAndVideo(videoBlob, selectedTrack.url);
                    } catch (mergeError) {
                        console.error("Audio merge failed, falling back to video-only.", mergeError);
                        setError("Couldn't add audio, but the video is ready.");
                    }
                }

                setVideoUrl(URL.createObjectURL(finalBlob));
                setGenerationStatus('Video generated successfully!');
            } else {
                 throw new Error("Video generation failed to return a valid link.");
            }

        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : "An unknown error occurred during video generation.";
            setError(errorMessage);
            setGenerationStatus(`Error: ${errorMessage}`);
        } finally {
            setIsGenerating(false);
        }
    };

    const handlePreviewAudio = (track: MusicTrack) => {
        if (audioPreviewRef.current) {
            audioPreviewRef.current.pause();
            audioPreviewRef.current = null;
        }
        if (track.url) {
            const audio = new Audio(track.url);
            audioPreviewRef.current = audio;
            audio.play().catch(e => console.error("Audio preview failed:", e));
        }
    };

    useEffect(() => {
        return () => {
            if (videoUrl) URL.revokeObjectURL(videoUrl);
            if (audioPreviewRef.current) audioPreviewRef.current.pause();
        };
    }, [videoUrl]);

    const handleStartOver = () => {
        setStartImage(null);
        setEndImage(null);
        setCurrentStep(1);
        setPrompt('');
        setScenePrompt('');
        setSelectedTrack(MUSIC_TRACKS[0]);
        setVideoUrl(null);
        setIsGenerating(false);
        setGenerationStatus('');
        setError(null);
    };
    
    const generateDownloadFilename = () => {
        if (!startImage) return 'generated_video.webm';
        let name = `${stockId}_from_${startImage.angle}`;
        if (endImage) {
            name += `_to_${endImage.angle}`;
        }
        return `${name}.webm`;
    };


    const ImageGallery = ({ onImageClick }: { onImageClick: (image: Result) => void }) => (
        <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 max-h-48 overflow-y-auto p-2 bg-black/20 rounded-lg">
            {images.map(image => (
                <div
                    key={image.id}
                    className="relative rounded-lg overflow-hidden cursor-pointer group"
                    onClick={() => onImageClick(image)}
                >
                    <div className={`absolute inset-0 border-4 rounded-lg transition-all ${
                        startImage?.id === image.id ? 'border-green-500' :
                        endImage?.id === image.id ? 'border-blue-500' :
                        'border-transparent group-hover:bg-white/20'
                    }`}></div>
                    <img src={image.cdn_url} alt={image.angle} className="w-full h-24 object-cover" />
                    {startImage?.id === image.id && <div className="absolute bottom-1 left-1 px-1.5 py-0.5 text-xs font-bold text-white bg-green-600/80 rounded">START</div>}
                    {endImage?.id === image.id && <div className="absolute bottom-1 left-1 px-1.5 py-0.5 text-xs font-bold text-white bg-blue-600/80 rounded">END</div>}
                </div>
            ))}
        </div>
    );

    return (
        <div className="w-full">
            <div className="flex justify-between items-center mb-6">
                <h2 className="text-3xl font-bold text-white">Generate Video</h2>
                <button
                    onClick={onBack}
                    className="px-6 py-2 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors flex items-center gap-2"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                    Back to Images
                </button>
            </div>
            
             <div className="p-6 bg-gray-900/70 backdrop-blur-md border border-white/10 rounded-lg shadow-lg space-y-6">
                {!isGenerating && !videoUrl && (
                     <div className="space-y-6">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <FramePreview title="Start Frame" image={startImage} isActive={currentStep === 1} onClear={() => handleClearSelection('start')}>
                                 <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-gray-500" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm.707-10.293a1 1 0 00-1.414-1.414l-3 3a1 1 0 000 1.414l3 3a1 1 0 001.414-1.414L9.414 11H13a1 1 0 100-2H9.414l1.293-1.293z" clipRule="evenodd" /></svg>
                            </FramePreview>
                             <FramePreview title="End Frame (Optional)" image={endImage} isActive={currentStep === 2} onClear={() => handleClearSelection('end')}>
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-gray-500" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm.707-10.293a1 1 0 00-1.414-1.414l-3 3a1 1 0 000 1.414l3 3a1 1 0 001.414-1.414L9.414 11H13a1 1 0 100-2H9.414l1.293-1.293z" clipRule="evenodd" transform="scale(-1 1) translate(-20 0)"/></svg>
                            </FramePreview>
                        </div>

                        <div className="pt-4 border-t border-gray-700">
                            {currentStep === 1 && (
                                <div className="text-center space-y-4">
                                    <h3 className="text-lg font-semibold text-white">Step 1: Choose your starting image</h3>
                                    <p className="text-sm text-gray-400">Click an image from the gallery below to begin.</p>
                                    <ImageGallery onImageClick={handleImageSelect} />
                                </div>
                            )}
                            {currentStep === 2 && (
                                <div className="text-center space-y-4">
                                    <h3 className="text-lg font-semibold text-white">Step 2: Choose an optional ending image</h3>
                                    <p className="text-sm text-gray-400">This will create a transition effect. You can also skip this.</p>
                                    <ImageGallery onImageClick={handleImageSelect} />
                                     <button
                                        onClick={handleSkipToEnd}
                                        className="px-6 py-2 rounded-md bg-gray-600 hover:bg-gray-500 text-white font-semibold transition-colors text-sm"
                                    >
                                        Skip & Add Prompt
                                    </button>
                                </div>
                            )}
                             {currentStep === 3 && (
                                <div className="space-y-4">
                                    <div className="text-center">
                                      <h3 className="text-lg font-semibold text-white">Step 3: Describe the Video</h3>
                                      <p className="text-sm text-gray-400">Not sure what to write? Use a pre-loaded idea or let AI suggest a prompt.</p>
                                    </div>
                                    <div className="flex flex-wrap gap-2 justify-center">
                                        {PRELOADED_PROMPTS.map(p => (
                                            <button key={p} onClick={() => setPrompt(p)} className="px-3 py-1.5 text-xs font-medium rounded-full transition-colors duration-200 bg-gray-800/60 text-gray-300 hover:bg-gray-700/80">
                                                {p}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="relative">
                                        <textarea
                                            value={prompt}
                                            onChange={(e) => setPrompt(e.target.value)}
                                            rows={3}
                                            placeholder="e.g., A cinematic shot of the car driving away, revealing a beautiful sunset..."
                                            className="block w-full bg-gray-800/60 border-gray-700 rounded-md shadow-sm py-2 px-3 text-white placeholder-gray-500 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleSuggestPrompt}
                                            disabled={isSuggestingPrompt || !startImage}
                                            className="absolute top-3 right-3 flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600/80 rounded-md hover:bg-indigo-500/80 transition-colors disabled:bg-gray-600 disabled:cursor-not-allowed"
                                            title="Use AI to generate a prompt suggestion"
                                        >
                                            {isSuggestingPrompt ? (
                                                <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                                            ) : (
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5 2a1 1 0 00-1 1v1.618a4.5 4.5 0 000 8.764V17a1 1 0 001 1h1a1 1 0 001-1v-2.382a4.5 4.5 0 000-8.764V3a1 1 0 00-1-1H5zM6 6a2.5 2.5 0 014.135 1.897l.256.9a.5.5 0 00.89.256l.4-.693A2.5 2.5 0 0114 8.5a2.5 2.5 0 01-2.25 2.45V17h-1.5V10.95a2.5 2.5 0 01-2.25-2.45 2.5 2.5 0 01.307-1.22l.4-.693a.5.5 0 00.89-.256l.256-.9A2.5 2.5 0 016 6zM15 2a1 1 0 00-1 1v1.618a4.5 4.5 0 000 8.764V17a1 1 0 001 1h1a1 1 0 001-1v-2.382a4.5 4.5 0 000-8.764V3a1 1 0 00-1-1h-1z" clipRule="evenodd" /></svg>
                                            )}
                                            <span>Suggest</span>
                                        </button>
                                    </div>
                                     <div>
                                        <label htmlFor="scenePrompt" className="block text-sm font-medium text-gray-400 mb-1">Additional Scene Details (Optional)</label>
                                        <textarea
                                            id="scenePrompt"
                                            value={scenePrompt}
                                            onChange={(e) => setScenePrompt(e.target.value)}
                                            rows={3}
                                            placeholder="e.g., Scene 1: Driving through a sun-drenched cityscape. Scene 2: The car cruises over a modern bridge..."
                                            className="block w-full bg-gray-800/60 border-gray-700 rounded-md shadow-sm py-2 px-3 text-white placeholder-gray-500 focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                                        />
                                    </div>
                                    <button
                                        onClick={() => setCurrentStep(4)}
                                        disabled={!prompt}
                                        className="w-full flex justify-center py-2 px-3 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-indigo-500 disabled:bg-gray-600 disabled:cursor-not-allowed"
                                    >
                                        Next: Add Music (Optional)
                                    </button>
                                </div>
                            )}
                            {currentStep === 4 && (
                                <div className="space-y-4">
                                    <h3 className="text-lg font-semibold text-white text-center">Step 4: Add Background Music (Optional)</h3>
                                    <div className="space-y-2 rounded-lg bg-black/20 p-4">
                                        {MUSIC_TRACKS.map(track => (
                                            <div key={track.name} className="flex items-center justify-between p-2 rounded-md hover:bg-white/10">
                                                <label className="flex items-center text-sm text-gray-300 cursor-pointer">
                                                    <input
                                                        type="radio"
                                                        name="music-track"
                                                        value={track.name}
                                                        checked={selectedTrack.name === track.name}
                                                        onChange={() => setSelectedTrack(track)}
                                                        className="h-4 w-4 text-indigo-600 border-gray-600 bg-gray-800/60 focus:ring-indigo-500"
                                                    />
                                                    <span className="ml-3">{track.name}</span>
                                                </label>
                                                {track.url && (
                                                    <button onClick={() => handlePreviewAudio(track)} className="text-indigo-400 hover:text-indigo-300" title={`Preview ${track.name}`}>
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clipRule="evenodd" /></svg>
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                    <button
                                        onClick={handleCreativeDirectorCheck}
                                        disabled={isValidating}
                                        className="w-full flex justify-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-green-600 hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-green-500 disabled:bg-gray-600"
                                    >
                                        {isValidating ? 'Checking Prompt...' : 'Generate Video'}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {isGenerating && (
                     <div className="text-center py-10">
                        <svg className="animate-spin mx-auto h-12 w-12 text-white mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                        <h3 className="text-xl font-semibold text-white">Generating Video...</h3>
                        <p className="text-gray-400 mt-2">{generationStatus}</p>
                        <p className="text-sm text-gray-500 mt-1">This can take a few minutes. Please don't close this window.</p>
                    </div>
                )}
                
                {error && <p className="text-center text-red-500 my-4">{error}</p>}

                {videoUrl && (
                    <div className="space-y-4">
                        <h3 className="text-xl font-semibold text-white">Result</h3>
                        <video src={videoUrl} controls autoPlay loop className="w-full rounded-lg" />
                         <div className="flex gap-4">
                            <a 
                                href={videoUrl} 
                                download={generateDownloadFilename()}
                                className="w-full text-center py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-green-600 hover:bg-green-700 flex items-center justify-center gap-2"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" /></svg>
                                Download Video
                            </a>
                            <button
                                onClick={handleStartOver}
                                className="w-full py-3 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700"
                            >
                                Generate Another Video
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {promptValidationResult.show && (
                <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
                    <div className="bg-gray-900/80 backdrop-blur-lg p-6 rounded-lg shadow-2xl w-full max-w-2xl border border-white/10 space-y-4">
                        <div className='flex items-center gap-3'>
                             <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                                <path d="M10 2a6 6 0 00-6 6c0 1.887-.454 3.665-1.257 5.234a.75.75 0 00.659 1.109A9.622 9.622 0 0010 16a9.622 9.622 0 006.598-2.657.75.75 0 00.66-1.109C16.454 11.665 16 9.887 16 8a6 6 0 00-6-6zM4.752 13.234C5.485 11.838 6 10.016 6 8a4 4 0 118 0c0 2.016.515 3.838 1.248 5.234A8.12 8.12 0 0110 14.5a8.12 8.12 0 01-5.248-1.266z" />
                            </svg>
                            <h3 className="text-xl font-semibold text-white">AI Creative Director Suggestion</h3>
                        </div>
                        <p className="text-sm text-gray-400">Your prompt is good, but our AI Creative Director thinks it could be even more cinematic. Here's a suggestion:</p>
                        
                        <div className="space-y-3">
                            <div>
                                <label className="text-xs font-semibold text-gray-500 uppercase">Your Prompt</label>
                                <p className="text-sm p-3 bg-black/20 rounded-md border border-gray-700">{promptValidationResult.original}</p>
                            </div>
                            <div>
                                <label className="text-xs font-semibold text-green-400 uppercase">Suggested Prompt</label>
                                <p className="text-sm p-3 bg-green-900/20 rounded-md border border-green-700">{promptValidationResult.improved}</p>
                            </div>
                        </div>

                        <div className="flex justify-end gap-4 pt-4">
                            <button onClick={() => startGeneration(promptValidationResult.original)} className="px-4 py-2 rounded-md bg-gray-600 hover:bg-gray-500 text-white font-semibold transition-colors">Use Original</button>
                            <button onClick={() => startGeneration(promptValidationResult.improved)} className="px-4 py-2 rounded-md bg-green-600 hover:bg-green-500 text-white font-semibold transition-colors">Use Suggestion & Generate</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default VideoGenerator;
