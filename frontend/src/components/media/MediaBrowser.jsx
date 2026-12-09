/**
 * MediaBrowser Component
 * 
 * Comprehensive media file browser with:
 * - Grid and list view modes
 * - Advanced search and filtering
 * - File selection and management
 * - Thumbnail previews
 * - Pagination
 */

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
    Search,
    Grid3X3,
    List,
    FileImage,
    FileVideo,
    FileAudio,
    FileText,
    File,
    FolderOpen,
    Loader2,
    CheckCircle,
    CheckSquare,
    Square,
    X,
    ChevronLeft,
    ChevronRight,
    Edit3,
    ArrowLeft,
    RefreshCw,
    Eye
} from 'lucide-react';
import { mediaApi } from '../../api';
import { useGlobalNotifications } from '../../contexts/GlobalNotificationContext';
import BulkOperations from './BulkOperations';
import OptimizedImage from './OptimizedImage';
import MediaEditForm from './MediaEditForm';
import MediaSearchWidget from './MediaSearchWidget';
import DuplicateResolveDialog from './DuplicateResolveDialog';
import SimplifiedApprovalForm from './SimplifiedApprovalForm';
import ImageQuickView from './ImageQuickView';
import ImageVersionContextMenu from './ImageVersionContextMenu';
import ImageVersionUploadDialog from './ImageVersionUploadDialog';
import { extractErrorMessage } from '../../utils/errorHandling';
import { getImageAspectRatio, getGridSpan, isExtendedImage } from '../../utils/imageGridLayout';
import './MediaBrowser.css';

const MediaBrowser = ({
    onFileSelect,
    onFilesLoaded,
    selectionMode = 'single', // 'single', 'multiple', 'none'
    fileTypes = [], // Filter by file types
    requireTags = false, // Only show files with at least one tag
    namespace,
    showUploader = true,
    singleUpload = false,
    refreshTrigger = 0, // External trigger to force refresh
    prefilterTags = [], // Initial tag filter (array of tag IDs)
    hideShowDeleted = true, // Only management surfaces expose the Trash view
    hideTypeFilter = false, // Hide the type filter dropdown
    onPendingApprovalChange, // Callback when pending approval state changes
    hideInlineApprovalForm = false, // Hide the inline approval form (when using external pending tab)
    onPendingFilesCreated, // Callback when files are uploaded to pending state
    onApprovedFiles, // Callback to use newly approved uploads in the parent context
    hideActions = false, // Hide the actions column/buttons
    compact = false, // Compact view for modals
    previewOpensEditor = false, // Only enabled in the media manager, not media pickers
    defaultViewMode = 'grid' // grid or list
}) => {
    const [files, setFiles] = useState([]);
    const [loading, setLoading] = useState(false);
    const [viewMode, setViewMode] = useState(defaultViewMode); // 'grid', 'list'
    const [selectedFiles, setSelectedFiles] = useState([]);
    const [searchTerms, setSearchTerms] = useState([]);
    const [filters, setFilters] = useState({
        fileType: '',
        tags: prefilterTags,
        collections: [],
        showDeleted: false,
        imageOrigin: null
    });
    const [pagination, setPagination] = useState({
        page: 1,
        pageSize: 20,
        totalPages: 1,
        count: 0
    });
    const [isDragOver, setIsDragOver] = useState(false);
    const [uploadState, setUploadState] = useState('idle'); // idle, uploading, complete
    const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
    const [duplicateFiles, setDuplicateFiles] = useState([]);
    const [pendingUploadFiles, setPendingUploadFiles] = useState([]);
    const [pendingApprovalFiles, setPendingApprovalFiles] = useState([]);
    const [showApprovalForm, setShowApprovalForm] = useState(false);

    const [editingFile, setEditingFile] = useState(null);
    const [currentView, setCurrentView] = useState('library'); // 'library' | 'edit'
    const [quickViewImage, setQuickViewImage] = useState(null);
    const [versionMenu, setVersionMenu] = useState(null);
    const [versionUploadFile, setVersionUploadFile] = useState(null);

    // Ref for approval form to scroll into view
    const approvalFormRef = useRef(null);

    // Notify parent when pending approval state changes
    useEffect(() => {
        if (onPendingApprovalChange) {
            onPendingApprovalChange(showApprovalForm && pendingApprovalFiles.length > 0, pendingApprovalFiles);
        }
    }, [showApprovalForm, pendingApprovalFiles, onPendingApprovalChange]);

    // Auto-switch to list view when document filter is selected
    useEffect(() => {
        if (filters.fileType === 'document') {
            setViewMode('list');
        }
    }, [filters.fileType]);

    const { addNotification } = useGlobalNotifications();
    const imageOnly = fileTypes.length === 1 && fileTypes[0] === 'image';

    // Use refs to avoid dependency issues
    const paginationRef = useRef(pagination);
    paginationRef.current = pagination;

    const memoizedFileTypes = useMemo(() => fileTypes, [fileTypes]);

    const latestFileRequest = useRef(0);

    // Load files
    const queryFiles = useCallback(async (resetPage = false, customPage = null, customPageSize = null) => {
        const request = ++latestFileRequest.current;
        setLoading(true);

        try {
            const currentPagination = paginationRef.current;
            const currentPage = resetPage ? 1 : (customPage || currentPagination.page);
            const currentPageSize = customPageSize || currentPagination.pageSize;
            // Convert search terms to structured search parameters
            const textTerms = searchTerms.filter(term => term.type === 'text');
            const tagTerms = searchTerms.filter(term => term.type === 'tag');

            const params = {
                page: currentPage,
                pageSize: currentPageSize,
                namespace: namespace,
                show_deleted: filters.showDeleted,
                deleted_only: filters.showDeleted,
                ...(requireTags ? { has_tags: true } : {}),
                ...(filters.imageOrigin === null ? {} : { image_origin: filters.imageOrigin ? 'ai' : 'not_ai' }),
            };

            // Add text search (only one allowed)
            if (textTerms.length > 0) {
                params.text_search = textTerms[0].value;
            }

            // Add tag searches (multiple allowed, work as AND)
            if (tagTerms.length > 0) {
                params.classification_ids = tagTerms.map(term => term.id);
                params.classification_match = 'all';
                params.include_descendants = false;
            }

            // Apply file type filter from dropdown if specified
            if (filters.fileType) {
                params.file_type = filters.fileType;
            }

            // Apply file type filter from prop if specified (and no dropdown filter)
            if (!filters.fileType && memoizedFileTypes.length > 0) {
                params.file_type = memoizedFileTypes[0]; // Simple implementation
            }

            // Apply tag and collection filters
            if (filters.tags && filters.tags.length > 0) {
                params.tags = filters.tags;
            }

            if (filters.collections && filters.collections.length > 0) {
                params.collections = filters.collections;
            }

            const result = await mediaApi.search.search(params);
            if (request !== latestFileRequest.current) return;

            // Handle direct API response
            setFiles(result.results || []);
            setPagination({
                page: result.page || currentPage,
                pageSize: result.pageSize || result.page_size || currentPageSize,
                totalPages: result.totalPages || result.total_pages || 1,
                count: result.count || 0
            });
        } catch (error) {
            if (request !== latestFileRequest.current) return;
            console.error('Error loading files:', error);
            addNotification('Failed to load media files', 'error');
            setFiles([]);
        } finally {
            if (request === latestFileRequest.current) {
                setLoading(false);
                if (onFilesLoaded) onFilesLoaded();
            }
        }
    }, [searchTerms, filters, namespace, memoizedFileTypes, requireTags, addNotification]);

    const queryFilesRef = useRef(queryFiles);
    queryFilesRef.current = queryFiles;
    const loadFiles = useCallback((...options) => queryFilesRef.current(...options), []);

    // Load files on mount and when dependencies change
    useEffect(() => {
        if (namespace) {
            loadFiles(true);
        }
    }, [namespace, searchTerms, filters]);

    // Reload files when refreshTrigger changes (from external source like file approval)
    useEffect(() => {
        if (refreshTrigger > 0 && namespace) {
            loadFiles(false); // Don't reset page, just refresh current view
        }
    }, [refreshTrigger]);

    // File selection handlers
    const handleFileClick = (file) => {
        if (selectionMode === 'none') return;

        if (selectionMode === 'single') {
            setSelectedFiles([file]);
            if (onFileSelect) {
                onFileSelect(file);
            }
        } else if (selectionMode === 'multiple') {
            setSelectedFiles(prev => {
                const isSelected = prev.some(f => f.id === file.id);
                const newSelection = isSelected
                    ? prev.filter(f => f.id !== file.id)
                    : [...prev, file];

                if (onFileSelect) {
                    onFileSelect(newSelection);
                }
                return newSelection;
            });
        }
    };

    // Select all filtered files (on current page)
    const handleSelectAll = () => {
        if (selectionMode !== 'multiple') return;

        setSelectedFiles(files);
        if (onFileSelect) {
            onFileSelect(files);
        }
    };

    // Deselect all files
    const handleDeselectAll = () => {
        setSelectedFiles([]);
        if (onFileSelect) {
            onFileSelect([]);
        }
    };

    // Handle quick view button click
    const handleQuickViewClick = (file, event) => {
        event.stopPropagation(); // Prevent file selection
        setQuickViewImage(file);
    };

    // Handle edit button click
    const handleRestoreClick = async (file, event) => {
        event.stopPropagation(); // Prevent file selection

        try {
            await mediaApi.files.restore(file.id)();
            addNotification('File restored successfully', 'success');
            loadFiles(); // Refresh the list
        } catch (error) {
            console.error('Failed to restore file:', error);
            addNotification('Failed to restore file', 'error');
        }
    };

    const handleEditClick = async (file, event) => {
        event.stopPropagation(); // Prevent file selection

        try {
            // Fetch full file details including collections
            const detailedFile = await mediaApi.files.get(file.id)();
            setEditingFile(detailedFile);
            setCurrentView('edit');
        } catch (error) {
            console.error('Failed to fetch file details:', error);
            addNotification('Failed to load file details', 'error');
        }
    };

    const handleImageContextMenu = (file, event) => {
        if (file.isDeleted) return;
        event.preventDefault();
        event.stopPropagation();
        setQuickViewImage(null);
        setVersionMenu({ file, x: event.clientX, y: event.clientY });
    };

    // Handle edit form save
    const handleEditSave = (updatedFile) => {
        setEditingFile(null);
        setCurrentView('library');
        // Refresh the file list to show updated data
        loadFiles(true);
    };

    // Handle edit form cancel
    const handleEditCancel = () => {
        setEditingFile(null);
        setCurrentView('library');
    };

    // Handle back to library
    const handleBackToLibrary = () => {
        setEditingFile(null);
        setCurrentView('library');
    };

    const isFileSelected = (file) => {
        return selectedFiles.some(f => f.id === file.id);
    };

    // Search and filter handlers
    const handleSearchChange = (newSearchTerms) => {
        setSearchTerms(newSearchTerms);
    };

    const handleFilterChange = (filterType, value) => {
        setFilters(prev => ({
            ...prev,
            [filterType]: value
        }));
    };

    // Pagination handlers
    const handlePageChange = (newPage) => {
        loadFiles(false, newPage);
    };

    // Bulk operations handlers
    const handleBulkOperationComplete = (result) => {
        // Refresh file list after bulk operation
        loadFiles(true);
        setSelectedFiles([]);
    };

    const handleRestoreSelected = async () => {
        try {
            for (const file of selectedFiles) {
                await mediaApi.files.restore(file.id)();
            }
            addNotification(`Restored ${selectedFiles.length} file(s)`, 'success');
            setSelectedFiles([]);
            loadFiles(true);
        } catch (error) {
            addNotification('Could not restore every selected file', 'error');
            setSelectedFiles([]);
            loadFiles(true);
        }
    };

    // Upload handlers
    const handleDragOver = (e) => {
        e.preventDefault();
        setIsDragOver(true);
    };

    const handleDragLeave = (e) => {
        e.preventDefault();
        setIsDragOver(false);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragOver(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) {
            handleUpload(files);
        }
    };

    const handleFileInputChange = (e) => {
        const files = Array.from(e.target.files);
        if (files.length > 0) {
            handleUpload(files);
        }
    };

    const handleUpload = async (files, replaceDecisions = null) => {
        if (singleUpload && files.length > 1) {
            addNotification('Choose one image to replace the collection image', 'error');
            return;
        }
        if (imageOnly && files.some(file => !file.type.startsWith('image/'))) {
            addNotification('Only image files can be uploaded here', 'error');
            return;
        }
        if (!namespace) {
            addNotification('Please select a namespace before uploading', 'error');
            return;
        }

        setUploadState('uploading');

        try {
            const uploadData = {
                files: files,
                namespace: namespace
            };

            // Add replace decisions if provided
            if (replaceDecisions) {
                uploadData.replaceFiles = replaceDecisions;
            }

            const result = await mediaApi.upload.upload(uploadData);

            // Check for duplicates needing action first
            if (result.hasErrors && result.errors?.length > 0) {
                const duplicatesNeedingAction = result.errors.filter(
                    err => err.status === 'needs_action'
                );

                if (duplicatesNeedingAction.length > 0) {
                    // Check if ALL duplicates are pending files (already uploaded, awaiting approval)
                    const allArePending = duplicatesNeedingAction.every(
                        err => err.reason === 'duplicate_pending'
                    );

                    if (allArePending) {
                        // Auto-reuse: Add existing pending files to approval form
                        const existingPendingFiles = duplicatesNeedingAction
                            .map(err => err.existing_file)
                            .filter(file => file && file.is_pending);

                        if (existingPendingFiles.length > 0) {
                            // Convert to pending file format for approval form
                            const pendingForApproval = existingPendingFiles.map(existing => ({
                                id: existing.id,
                                originalFilename: existing.original_filename || existing.filename,
                                fileType: existing.file_type || 'image',
                                contentType: existing.content_type,
                                fileSize: existing.file_size,
                                createdAt: existing.created_at,
                                status: existing.status
                            }));

                            setUploadState('idle');

                            // If callback provided, notify parent to switch to pending tab
                            if (onPendingFilesCreated) {
                                onPendingFilesCreated(pendingForApproval);
                            } else if (!hideInlineApprovalForm) {
                                // Fallback: show inline approval form if no callback
                                setPendingApprovalFiles(pendingForApproval);
                                setShowApprovalForm(true);
                            }

                            addNotification(
                                `Reusing ${existingPendingFiles.length} existing pending file(s)`,
                                'info'
                            );
                            return;
                        }
                    }

                    // For non-pending duplicates, show the dialog
                    setPendingUploadFiles(files);
                    setDuplicateFiles(duplicatesNeedingAction);
                    setDuplicateDialogOpen(true);
                    setUploadState('idle');
                    return;
                }
            }

            // Handle direct API response
            const uploadedFiles = result.uploadedFiles || result.uploaded_files || [];
            const uploadedCount = uploadedFiles.length || result.successCount || 0;
            const rejectedCount = result.rejectedFiles?.length || result.rejectedCount || 0;
            const errorCount = result.errors?.length || result.errorCount || 0;

            // Check if uploaded files are pending (need approval)
            if (uploadedCount > 0 && uploadedFiles.length > 0) {
                // Files were uploaded to pending state
                setUploadState('idle');

                // If callback provided, notify parent to switch to pending tab
                if (onPendingFilesCreated) {
                    onPendingFilesCreated(uploadedFiles);
                } else if (!hideInlineApprovalForm) {
                    // Fallback: show inline approval form if no callback
                    setPendingApprovalFiles(uploadedFiles);
                    setShowApprovalForm(true);
                }
                // Don't show success notification yet - wait for approval
            } else if (uploadedCount > 0) {
                // Files were directly approved (shouldn't happen with current backend)
                addNotification(`${uploadedCount} files uploaded successfully`, 'success');
                loadFiles(true); // Refresh file list
                setUploadState('complete');
                setTimeout(() => {
                    setUploadState('idle');
                }, 2000);
            }

            if (rejectedCount > 0) {
                // Show detailed rejection messages
                result.rejectedFiles.forEach(rejection => {
                    const message = rejection.error || 'File rejected';
                    addNotification(message, 'warning');
                });
            }

            if (errorCount > 0) {
                // Show detailed error messages
                result.errors.forEach(error => {
                    const message = error.error || 'Upload failed';
                    const details = error.technical_details ? `: ${error.technical_details}` : '';
                    addNotification(`${error.filename}: ${message}${details}`, 'error');
                });
            }

            // If no files were uploaded (all rejected or errored), reset state
            if (uploadedCount === 0) {
                setUploadState('idle');
            }

        } catch (error) {
            console.error('Upload error:', error);

            // Handle structured error responses
            if (error.context?.data) {
                const responseData = error.context.data;

                // Check for duplicates needing action in error response too
                if (responseData.errors?.length > 0) {
                    const duplicatesNeedingAction = responseData.errors.filter(
                        err => err.status === 'needs_action'
                    );

                    if (duplicatesNeedingAction.length > 0) {
                        // Check if ALL duplicates are pending files (already uploaded, awaiting approval)
                        const allArePending = duplicatesNeedingAction.every(
                            err => err.reason === 'duplicate_pending'
                        );

                        if (allArePending) {
                            // Auto-reuse: Add existing pending files to approval form
                            const existingPendingFiles = duplicatesNeedingAction
                                .map(err => err.existing_file)
                                .filter(file => file && file.is_pending);

                            if (existingPendingFiles.length > 0) {
                                // Convert to pending file format for approval form
                                const pendingForApproval = existingPendingFiles.map(existing => ({
                                    id: existing.id,
                                    originalFilename: existing.original_filename || existing.filename,
                                    fileType: existing.file_type || 'image',
                                    contentType: existing.content_type,
                                    fileSize: existing.file_size,
                                    createdAt: existing.created_at,
                                    status: existing.status
                                }));

                                setUploadState('idle');

                                // If callback provided, notify parent to switch to pending tab
                                if (onPendingFilesCreated) {
                                    onPendingFilesCreated(pendingForApproval);
                                } else if (!hideInlineApprovalForm) {
                                    // Fallback: show inline approval form if no callback
                                    setPendingApprovalFiles(pendingForApproval);
                                    setShowApprovalForm(true);
                                }

                                addNotification(
                                    `Reusing ${existingPendingFiles.length} existing pending file(s)`,
                                    'info'
                                );
                                return;
                            }
                        }

                        // For non-pending duplicates, show the dialog
                        setPendingUploadFiles(files);
                        setDuplicateFiles(duplicatesNeedingAction);
                        setDuplicateDialogOpen(true);
                        setUploadState('idle');
                        return;
                    }
                }

                // Show rejected file messages
                if (responseData.rejectedFiles?.length > 0) {
                    responseData.rejectedFiles.forEach(rejection => {
                        const message = rejection.error || 'File rejected';
                        addNotification(message, 'warning');
                    });
                }

                // Show error messages
                if (responseData.errors?.length > 0) {
                    responseData.errors.forEach(error => {
                        const message = error.error || 'Upload failed';
                        const details = error.technical_details ? `: ${error.technical_details}` : '';
                        addNotification(`${error.filename}: ${message}${details}`, 'error');
                    });
                }
            } else {
                // Handle generic errors
                const errorMessage = extractErrorMessage(error, 'Upload failed');
                addNotification(errorMessage, 'error');
            }

            setUploadState('idle');
        }
    };

    // Handle duplicate resolution
    const handleDuplicateResolve = useCallback((decisions) => {
        setDuplicateDialogOpen(false);
        setDuplicateFiles([]);

        // Create a clean copy of decisions to avoid circular references
        const cleanDecisions = {};
        Object.keys(decisions).forEach(filename => {
            const decision = decisions[filename];
            cleanDecisions[filename] = {
                action: decision.action,
                existing_file_id: decision.existing_file_id,
                pending_file_id: decision.pending_file_id
            };
        });

        // Retry upload with user's decisions
        handleUpload(pendingUploadFiles, cleanDecisions);
    }, [pendingUploadFiles]);

    const handleDuplicateCancel = useCallback(() => {
        setDuplicateDialogOpen(false);
        setDuplicateFiles([]);
        setPendingUploadFiles([]);
        setUploadState('idle');
    }, []);

    // Handle approval completion
    const handleApprovalComplete = useCallback(async (approvedFiles) => {
        setShowApprovalForm(false);
        setPendingApprovalFiles([]);

        // Refresh the file list to show newly approved files
        await loadFiles(true);
        if (onApprovedFiles) {
            await onApprovedFiles(approvedFiles);
        }

        const count = approvedFiles?.length || 0;
        addNotification(
            `${count} file${count !== 1 ? 's' : ''} approved and ready to use`,
            'success'
        );
    }, [loadFiles, addNotification, onApprovedFiles]);

    // Handle approval cancellation
    const handleApprovalCancel = useCallback(() => {
        setShowApprovalForm(false);
        setPendingApprovalFiles([]);
        addNotification('Upload cancelled. Files remain pending approval.', 'info');
    }, [addNotification]);

    // File size formatter
    const formatFileSize = (bytes) => {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    };

    // Format date
    const formatDate = (dateString) => {
        return new Date(dateString).toLocaleDateString();
    };

    // Render file thumbnail
    const renderThumbnail = (file, width = 150, height = width, objectFit = 'cover') => {
        const fileType = file.fileType || file.file_type;
        const originalUrl = file.imgproxyBaseUrl || file.fileUrl;

        if (fileType === 'image' && originalUrl) {
            // Use OptimizedImage component for better loading and error handling
            return (
                <OptimizedImage
                    src={originalUrl}
                    alt={file.title || file.original_filename || 'Media file'}
                    width={width}
                    height={height}
                    actualWidth={file.width}
                    actualHeight={file.height}
                    quality={90}
                    resizeType="fit"
                    fillContainer={objectFit === 'cover'}
                    objectPosition={`${(file.focalPoint?.x ?? file.focal_point?.x ?? 0.5) * 100}% ${(file.focalPoint?.y ?? file.focal_point?.y ?? 0.5) * 100}%`}
                    className={`w-full h-full object-${objectFit}`}
                    loading="lazy"
                    fallback={
                        <div className="w-full h-full flex items-center justify-center bg-gray-100">
                            <FileImage className="w-8 h-8 text-blue-500" />
                        </div>
                    }
                />
            );
        }

        // File type icons for non-images
        const getFileIcon = (fileType) => {
            switch (fileType) {
                case 'image':
                    return <FileImage className="w-8 h-8 text-blue-500" />;
                case 'video':
                    return <FileVideo className="w-8 h-8 text-purple-500" />;
                case 'audio':
                    return <FileAudio className="w-8 h-8 text-green-500" />;
                case 'document':
                    return <FileText className="w-8 h-8 text-red-500" />;
                default:
                    return <File className="w-8 h-8 text-gray-500" />;
            }
        };

        return (
            <div className="-full h-full flex items-center justify-center bg-gray-100 rounded">
                {getFileIcon(fileType)}
            </div>
        );
    };

    // Render grid view with dynamic sizing for wide images
    const renderGridView = () => (
        <div className={`grid ${compact ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 p-2' : 'grid-cols-6 md:grid-cols-9 lg:grid-cols-12 gap-4 p-4'}`} style={{ gridAutoRows: 'auto' }}>
            {files.map((file) => {
                const aspectRatio = getImageAspectRatio(file);
                const { colSpan, orientation } = getGridSpan(aspectRatio);
                const isExtended = isExtendedImage(aspectRatio);
                const isImage = file.fileType === 'image' || file.file_type === 'image';
                const isTall = aspectRatio && aspectRatio < 0.7; // Tall images have aspect ratio < 0.7
                const canEditPreview = previewOpensEditor && isImage && !file.isDeleted;
                const PreviewTag = canEditPreview ? 'button' : 'div';

                // Use dynamic column span from getGridSpan, or auto for compact mode
                const gridStyle = {
                    gridColumn: compact ? 'auto' : `span ${colSpan}`
                };

                // Match the requested image to the card's visible proportions at 2x density.
                const imageWidth = compact ? 400 : Math.floor((colSpan / 4) * 800);
                const imageHeight = compact ? 240 : 600;
                // Picker thumbnails keep the whole image visible; collection mosaics apply the saved focus when cropping.
                const objectFit = compact ? 'contain' : aspectRatio == null || aspectRatio < 1 || aspectRatio > 2.5 ? 'contain' : 'cover';
                // Keep enough pixels for the visible area without cropping on the server.
                const safeAspectRatio = aspectRatio || 1;
                const requestedWidth = objectFit === 'cover' ? Math.ceil(Math.max(imageWidth, imageHeight * safeAspectRatio)) : imageWidth;
                const requestedHeight = objectFit === 'cover' ? Math.ceil(Math.max(imageHeight, imageWidth / safeAspectRatio)) : imageHeight;

                return (
                    <div
                        key={file.id}
                        className={`
                            group cursor-pointer border-2 transition-all duration-200 hover:shadow-md relative flex flex-col
                            ${isFileSelected(file)
                                ? 'border-blue-500 bg-blue-50 shadow-md'
                                : 'border-gray-200 hover:border-gray-300'
                            }
                        `}
                        style={gridStyle}
                        onClick={() => handleFileClick(file)}
                        title={`${orientation}${aspectRatio ? ` - AR: ${aspectRatio.toFixed(2)}` : ''}`}
                    >
                        {/* Quick View Button (for extended images only) */}
                        {isExtended && isImage && !file.isDeleted && !compact && (
                            <button
                                onClick={(e) => handleQuickViewClick(file, e)}
                                className="absolute top-2 left-2 z-10 p-1.5 bg-black/50 hover:bg-black/70 text-white rounded-full shadow-md transition-all duration-200 opacity-0 group-hover:opacity-100"
                                title="Quick view full image"
                            >
                                <Eye className="w-3.5 h-3.5" />
                            </button>
                        )}

                        {/* Action Buttons */}
                        {!hideActions && !compact && (
                            <div className="absolute top-2 right-2 z-10 flex gap-1">
                                {file.isDeleted ? (
                                    <>
                                        <button
                                            onClick={(e) => handleRestoreClick(file, e)}
                                            className="p-1.5 bg-green-500 text-white rounded-full shadow-md transition-opacity duration-200 hover:bg-green-600"
                                            title="Restore file"
                                        >
                                            <RefreshCw className="w-3.5 h-3.5" />
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        onClick={(e) => handleEditClick(file, e)}
                                        className="p-1.5 bg-white rounded-full shadow-md transition-opacity duration-200 hover:bg-gray-50"
                                        title="Edit file"
                                    >
                                        <Edit3 className="w-3.5 h-3.5 text-gray-600" />
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Deleted Status Badge */}
                        {file.isDeleted && (
                            <div className={`absolute top-2 left-2 z-10 px-2 py-1 bg-red-500 text-white text-xs font-medium rounded-full shadow-md ${compact ? 'scale-75' : ''}`}>
                                Deleted
                            </div>
                        )}

                        <PreviewTag type={canEditPreview ? 'button' : undefined}
                            aria-label={canEditPreview ? `Edit image: ${file.title}` : undefined}
                            onClick={canEditPreview ? (e) => handleEditClick(file, e) : undefined}
                            onContextMenu={!hideActions && isImage ? (e) => handleImageContextMenu(file, e) : undefined}
                            className={`media-browser-grid-preview ${compact ? 'media-browser-grid-preview--compact' : ''} w-full flex-1 flex items-center justify-center bg-gray-50 ${canEditPreview ? 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600' : ''} ${compact ? 'h-[120px] max-h-[120px]' : `p-2 ${isTall ? 'h-[300px] max-h-[300px]' : 'min-h-[300px]'}`}`}>
                            {renderThumbnail(file, requestedWidth, requestedHeight, objectFit)}
                        </PreviewTag>
                        <div className={`${compact ? 'p-1.5' : 'p-3'} border-t border-gray-100 flex-shrink-0`}>
                            <div
                                className={`${compact ? 'text-xs' : 'text-sm'} font-medium text-gray-900 truncate mb-0.5`}
                                title={file.title}
                                role="heading" aria-level="4">
                                {file.title}
                            </div>
                            {!compact && (
                                <div className="text-xs text-gray-500 mb-1">
                                    {file.fileType || file.file_type} • {formatFileSize(file.fileSize || file.file_size)}
                                </div>
                            )}
                            {(file.width && file.height && !compact) && (
                                <div className="text-xs text-gray-400">{file.width}x{file.height}</div>
                            )}
                            {/* Tags */}
                            {file.tags && file.tags.length > 0 && !compact && (
                                <div className="flex gap-1 mt-1.5 flex-wrap">
                                    {file.tags.slice(0, 4).map(tag => (
                                        <span
                                            key={tag.id}
                                            className="px-1.5 py-0.5 rounded text-[10px] font-medium truncate max-w-[70px]"
                                            style={{
                                                backgroundColor: tag.color || '#3B82F6',
                                                color: '#fff'
                                            }}
                                            title={tag.name}
                                        >
                                            {tag.name}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );

    // Render list view
    const renderListView = () => (
        <div className="overflow-x-auto">
            <div className={`grid min-w-[850px] ${hideActions || compact ? 'grid-cols-11' : 'grid-cols-12'} gap-4 p-4 bg-gray-50 border-b border-gray-200 text-sm font-medium text-gray-700`}>
                <div className="col-span-2">Preview</div>
                <div className="col-span-3">Title</div>
                <div className="col-span-2">Type</div>
                <div className="col-span-1">Size</div>
                <div className="col-span-3">Created</div>
                {!(hideActions || compact) && <div className="col-span-1">Actions</div>}
            </div>
            {files.map((file) => {
                const canEditPreview = previewOpensEditor && (file.fileType === 'image' || file.file_type === 'image') && !file.isDeleted;
                const PreviewTag = canEditPreview ? 'button' : 'div';
                return <div
                    key={file.id}
                    className={`
                        group grid min-w-[850px] ${hideActions || compact ? 'grid-cols-11' : 'grid-cols-12'} gap-4 px-4 py-1 border-b border-gray-100 cursor-pointer transition-colors hover:bg-gray-50 items-center
                        ${isFileSelected(file) ? 'bg-blue-50 border-blue-200' : ''}
                    `}
                    onClick={() => handleFileClick(file)}
                >
                    <div className="col-span-2">
                        <PreviewTag type={canEditPreview ? 'button' : undefined}
                            aria-label={canEditPreview ? `Edit image: ${file.title}` : undefined}
                            onClick={canEditPreview ? (e) => handleEditClick(file, e) : undefined}
                            onContextMenu={!hideActions && (file.fileType === 'image' || file.file_type === 'image') ? (e) => handleImageContextMenu(file, e) : undefined}
                            className={`flex w-24 h-20 items-center justify-center ${canEditPreview ? 'cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600' : ''}`}>
                            {renderThumbnail(file, 192, 160, 'contain')}
                        </PreviewTag>
                    </div>
                    <div className="col-span-3">
                        <div className="flex flex-col justify-center">
                            <span className="text-sm font-medium text-gray-900 truncate">{file.title}</span>
                            <span className="text-xs text-gray-500 truncate">{file.originalFilename || file.original_filename}</span>
                            {/* Tags */}
                            {file.tags && file.tags.length > 0 && (
                                <div className="flex gap-1 mt-1 flex-wrap">
                                    {file.tags.slice(0, 4).map(tag => (
                                        <span
                                            key={tag.id}
                                            className="px-1.5 py-0.5 rounded text-[10px] font-medium truncate max-w-[80px]"
                                            style={{
                                                backgroundColor: tag.color || '#3B82F6',
                                                color: '#fff'
                                            }}
                                            title={tag.name}
                                        >
                                            {tag.name}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="col-span-2 text-sm text-gray-600 capitalize flex items-center">{file.fileType || file.file_type}</div>
                    <div className="col-span-1 text-sm text-gray-600 flex items-center">{formatFileSize(file.fileSize || file.file_size)}</div>
                    <div className="col-span-3 text-sm text-gray-600 flex items-center">{formatDate(file.createdAt || file.created_at)}</div>
                    {!(hideActions || compact) && (
                        <div className="col-span-1 flex justify-center items-center gap-1">
                            {file.isDeleted ? (
                                <>
                                    <button
                                        onClick={(e) => handleRestoreClick(file, e)}
                                        className="p-1.5 text-green-600 hover:text-green-700 hover:bg-green-50 rounded transition-colors"
                                        title="Restore file"
                                    >
                                        <RefreshCw className="w-4 h-4" />
                                    </button>
                                </>
                            ) : (
                                <button
                                    onClick={(e) => handleEditClick(file, e)}
                                    className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded transition-colors"
                                    title="Edit file"
                                >
                                    <Edit3 className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                    )}
                    {file.isDeleted && (
                        <div className="absolute right-full mr-2 px-2 py-0.5 bg-red-500 text-white text-xs font-medium rounded-full">
                            Deleted
                        </div>
                    )}
                </div>
            })}
        </div>
    );

    // Edit File View Component
    const EditFileView = ({ file, namespace, onBack, onSave }) => {
        return (
            <div className="h-full flex flex-col bg-gray-50">
                {/* Header */}
                <div className="flex-shrink-0 bg-white border-b border-gray-200 px-6 py-4">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={onBack}
                            className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition-colors"
                        >
                            <ArrowLeft className="w-4 h-4" />
                            Back to Library
                        </button>
                        <div className="flex-1">
                            <div className="text-xl font-semibold text-gray-900" role="heading" aria-level="2">Edit File</div>
                            <div className="text-sm text-gray-600 mt-1">
                                Editing: {file.title || file.originalFilename}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-auto p-6">
                    <div className="max-w-4xl mx-auto">
                        <MediaEditForm
                            file={file}
                            namespace={namespace}
                            onSave={onSave}
                            onCancel={onBack}
                            onMediaUpdated={() => loadFiles(true)}
                            mode="edit"
                            showHeader={false}
                        />
                    </div>
                </div>
            </div>
        );
    };

    // Conditional rendering based on current view
    if (currentView === 'edit' && editingFile) {
        return (
            <EditFileView
                file={editingFile}
                namespace={namespace}
                onBack={handleBackToLibrary}
                onSave={handleEditSave}
            />
        );
    }

    return (
        <div className="flex flex-col">
            {/* Header, Upload Area, Selection Info */}
            <div>
                {/* Header */}
                <div className="flex flex-col sm:flex-row gap-4 p-4 bg-white border-b border-gray-200">
                    <div className="flex-1">
                        <MediaSearchWidget
                            searchTerms={searchTerms}
                            onChange={handleSearchChange}
                            namespace={namespace}
                            placeholder="Search media files..."
                            autoSearch={true}
                            autoSearchDelay={500}
                            imageOrigin={filters.imageOrigin}
                            onImageOriginChange={previewOpensEditor ? value => handleFilterChange('imageOrigin', value) : undefined}
                        />
                    </div>

                    <div className="flex items-start gap-2 flex-shrink-0">
                        {!hideShowDeleted && <button
                            type="button"
                            onClick={() => { setSelectedFiles([]); setFilters(previous => ({ ...previous, showDeleted: !previous.showDeleted })); }}
                            className={`px-3 py-2 text-sm border rounded ${filters.showDeleted ? 'border-blue-600 text-blue-600' : 'border-gray-300 text-gray-700'}`}
                            aria-pressed={filters.showDeleted}
                        >{filters.showDeleted ? 'Media Library' : 'Trash'}</button>}
                        {!hideTypeFilter && (
                            <select
                                value={filters.fileType}
                                onChange={(e) => handleFilterChange('fileType', e.target.value)}
                                className="px-3 py-2 text-sm font-medium border border-gray-300 rounded-md bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent h-[38px]"
                            >
                                <option value="">All Types</option>
                                <option value="image">Images</option>
                                <option value="video">Videos</option>
                                <option value="audio">Audio</option>
                                <option value="document">Documents</option>
                                <option value="other">Other</option>
                            </select>
                        )}

                        {/* Select All / Deselect All Button */}
                        {selectionMode === 'multiple' && files.length > 0 && (
                            <button
                                onClick={selectedFiles.length === files.length ? handleDeselectAll : handleSelectAll}
                                className="flex items-center gap-2 px-3 py-2 text-sm font-medium border border-gray-300 rounded-md bg-white text-gray-700 hover:bg-gray-50 transition-colors whitespace-nowrap"
                                title={selectedFiles.length === files.length ? 'Deselect all filtered files' : 'Select all filtered files on this page'}
                            >
                                {selectedFiles.length === files.length ? (
                                    <>
                                        <Square className="w-4 h-4" />
                                        Deselect All
                                    </>
                                ) : (
                                    <>
                                        <CheckSquare className="w-4 h-4" />
                                        Select All
                                    </>
                                )}
                            </button>
                        )}

                        <div className="flex rounded-md border border-gray-300 overflow-hidden">
                            <button
                                onClick={() => setViewMode('grid')}
                                className={`
                                        flex items-center gap-2 px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap
                                        ${viewMode === 'grid'
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-white text-gray-700 hover:bg-gray-50'
                                    }
                                    `}
                            >
                                <Grid3X3 className="w-4 h-4" />
                                Grid
                            </button>
                            <button
                                onClick={() => setViewMode('list')}
                                className={`
                                        flex items-center gap-2 px-3 py-2 text-sm font-medium transition-colors border-l border-gray-300 whitespace-nowrap
                                        ${viewMode === 'list'
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-white text-gray-700 hover:bg-gray-50'
                                    }
                                    `}
                            >
                                <List className="w-4 h-4" />
                                List
                            </button>
                        </div>
                    </div>
                </div>

                {/* Upload Area */}
                {showUploader && (
                    <div
                        className={`
                                m-4 border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-all duration-200
                                ${isDragOver
                                ? 'border-blue-500 bg-blue-50 scale-105'
                                : 'border-gray-300 bg-gray-50 hover:border-blue-400 hover:bg-blue-50'
                            }
                                ${uploadState === 'uploading'
                                ? 'border-green-500 bg-green-50 pointer-events-none opacity-70'
                                : ''
                            }
                            `}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        onClick={() => document.getElementById('file-input').click()}
                    >
                        <div className="pointer-events-none">
                            {uploadState === 'uploading' ? (
                                <div className="flex flex-col items-center gap-2">
                                    <Loader2 className="w-6 h-6 animate-spin text-green-600" />
                                    <div className="text-sm text-gray-700">Uploading files...</div>
                                </div>
                            ) : uploadState === 'complete' ? (
                                <div className="flex flex-col items-center gap-2">
                                    <CheckCircle className="w-6 h-6 text-green-600" />
                                    <div className="text-sm text-green-700 font-medium">Upload complete!</div>
                                </div>
                            ) : (
                                <div className="flex flex-col items-center gap-2">
                                    <FolderOpen className="w-8 h-8 text-gray-400" />
                                    <div>
                                        <div className="text-sm text-gray-700 mb-1">
                                            <span className="font-semibold">Drag files here</span> or <span className="text-blue-600 underline">click to browse</span>
                                        </div>
                                        <div className="text-xs text-gray-500">
                                            {imageOnly ? 'Supports images' : 'Supports images, documents, videos, and audio files'}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                        <input
                            id="file-input"
                            type="file"
                            multiple={!singleUpload}
                            accept={imageOnly ? 'image/*' : 'image/*,application/pdf,.doc,.docx,video/*,audio/*,.zip,application/zip'}
                            onChange={handleFileInputChange}
                            className="hidden"
                        />
                    </div>
                )}

                {/* Bulk Operations Interface */}
                {selectedFiles.length > 0 && filters.showDeleted && (
                    <div className="border-t border-gray-200 p-3 text-sm">
                        <span>{selectedFiles.length} deleted file(s) selected</span>
                        <button type="button" onClick={handleRestoreSelected} className="ml-3 px-3 py-1.5 rounded bg-blue-600 text-white">Restore selected</button>
                    </div>
                )}
                {selectedFiles.length > 0 && !filters.showDeleted && (
                    <BulkOperations
                        selectedFiles={selectedFiles}
                        namespace={namespace}
                        onOperationComplete={handleBulkOperationComplete}
                        onClose={() => setSelectedFiles([])}
                        className="border-0 shadow-none rounded-none bg-transparent p-0"
                        compact={true}
                        showSelectionHeader={true}
                    />
                )}

                {/* Simplified Approval Form */}
                {!hideInlineApprovalForm && showApprovalForm && pendingApprovalFiles.length > 0 && (
                    <div ref={approvalFormRef} className="border-t border-gray-200 bg-blue-50 p-4 m-4 rounded-lg">
                        <SimplifiedApprovalForm
                            pendingFiles={pendingApprovalFiles}
                            namespace={namespace}
                            onComplete={handleApprovalComplete}
                            onCancel={handleApprovalCancel}
                        />
                    </div>
                )}
            </div>

            {/* Content Section */}
            <div>
                {loading ? (
                    <div className="flex items-center justify-center h-64">
                        <div className="text-center">
                            <Loader2 className="w-8 h-8 animate-spin mx-auto mb-4 text-blue-600" />
                            <div className="text-gray-600">Loading media files...</div>
                        </div>
                    </div>
                ) : files.length === 0 ? (
                    <div className="flex items-center justify-center h-64">
                        <div className="text-center">
                            <FolderOpen className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                            <div className="text-gray-600">No files found</div>
                        </div>
                    </div>
                ) : (
                    <>
                        {viewMode === 'grid' ? renderGridView() : renderListView()}
                    </>
                )}
            </div>

            {/* Pagination */}
            {pagination.totalPages > 1 && (
                <div className="flex justify-between items-center px-4 py-3 bg-gray-50 border-t border-gray-200">
                    <button
                        onClick={() => handlePageChange(pagination.page - 1)}
                        disabled={pagination.page <= 1}
                        className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:text-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                        <ChevronLeft className="w-4 h-4" />
                        Previous
                    </button>

                    <span className="text-sm text-gray-600">
                        Page {pagination.page} of {pagination.totalPages} • {pagination.count} total files
                    </span>

                    <button
                        onClick={() => handlePageChange(pagination.page + 1)}
                        disabled={pagination.page >= pagination.totalPages}
                        className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:text-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                        Next
                        <ChevronRight className="w-4 h-4" />
                    </button>
                </div>
            )}

            {/* Duplicate Resolution Dialog */}
            {duplicateDialogOpen && (
                <DuplicateResolveDialog
                    duplicates={duplicateFiles}
                    onResolve={handleDuplicateResolve}
                    onCancel={handleDuplicateCancel}
                />
            )}

            {/* Image Quick View Modal */}
            {quickViewImage && (
                <ImageQuickView
                    image={quickViewImage}
                    onClose={() => setQuickViewImage(null)}
                    onImageContextMenu={hideActions ? undefined : (event) => handleImageContextMenu(quickViewImage, event)}
                />
            )}

            <ImageVersionContextMenu position={versionMenu} onClose={() => setVersionMenu(null)}
                onUpload={() => { setVersionUploadFile(versionMenu.file); setVersionMenu(null) }} />
            {versionUploadFile && <ImageVersionUploadDialog file={versionUploadFile} namespace={namespace}
                onClose={() => setVersionUploadFile(null)} onUploaded={() => loadFiles(false)} />}

        </div>
    );
};



export default MediaBrowser;
