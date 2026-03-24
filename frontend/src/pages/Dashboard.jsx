import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  BookOpen, HelpCircle, Code2,
  Pencil, Target, Menu, X,
} from "lucide-react";
import QuizComponent from "@/components/QuizComponent";
import DashboardSidebar from "@/components/dashboard/DashboardSidebar";
import WelcomeScreen from "@/components/dashboard/WelcomeScreen";
import CourseContent from "@/components/dashboard/CourseContent";
import ObjectiveQuestions from "@/components/dashboard/ObjectiveQuestions";
import CodeChallenges from "@/components/dashboard/CodeChallenges";
import EditCourse from "@/components/dashboard/EditCourse";
import CourseCreationModal from "@/components/dashboard/CourseCreationModal";
import CourseGenerationProgress from "@/components/dashboard/CourseGenerationProgress";
import { courseAPI } from "@/lib/api";

const actionTabs = [
  { id: "content", label: "Course Content", icon: BookOpen },
  { id: "quiz", label: "Quiz Questions", icon: HelpCircle },
  { id: "objective", label: "Subjective Ques", icon: Target },
  { id: "code", label: "Code Questions", icon: Code2 },
  { id: "edit", label: "Edit Course", icon: Pencil },
];

const Dashboard = () => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [viewMode, setViewMode] = useState("welcome");
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [activeTab, setActiveTab] = useState("content");
  const [activeLesson, setActiveLesson] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [createQuery, setCreateQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [generationStage, setGenerationStage] = useState("analyzing");
  const [generationProgress, setGenerationProgress] = useState(0);
  const [courses, setCourses] = useState([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [completedMap, setCompletedMap] = useState({});
  
  // Objective questions state
  const [objCurrent, setObjCurrent] = useState(0);
  const [objSelected, setObjSelected] = useState(null);
  const [objSubmitted, setObjSubmitted] = useState(false);
  const [objScore, setObjScore] = useState(0);

  // Load courses from API on mount
  useEffect(() => {
    const loadCourses = async () => {
      try {
        const fetchedCourses = await courseAPI.getAllCourses();
        const storedMap = JSON.parse(localStorage.getItem("courseCompletions") || "{}");
        setCompletedMap(storedMap);
        // Transform backend data to match frontend format
        const transformedCourses = fetchedCourses.map((course) => ({
          id: course._id || course.courseId,
          title: course.courseTitle || course.title,
          description: `Learn ${course.topic} with ${course.lessons?.length || 0} comprehensive modules`,
          progress: 0,
          totalLessons: course.lessons?.length || 0,
          completedLessons: storedMap[course._id || course.courseId]?.length || 0,
          completedLessonIds: storedMap[course._id || course.courseId] || [],
          lessons: course.lessons?.map((lesson, index) => ({
            id: index + 1,
            title: lesson.title,
            content: lesson.content,
            quiz: lesson.quiz || [],
            keyPoints: lesson.keyPoints || [],
          })) || [],
        }));
        setCourses(transformedCourses);
      } catch (error) {
        console.error('Error loading courses:', error);
        setCourses([]); // Set empty array on error
      } finally {
        setLoadingCourses(false);
      }
    };
    loadCourses();
  }, []);

  const selectCourse = (course) => {
    setSelectedCourse(course);
    setViewMode("course");
    setActiveTab("content");
    setActiveLesson(0);
    resetObj();
    setMobileMenuOpen(false);
  };

  const resetObj = () => { 
    setObjCurrent(0); 
    setObjSelected(null); 
    setObjSubmitted(false); 
    setObjScore(0); 
  };

  const handleOpenModal = () => {
    if (!createQuery.trim()) return;
    setShowModal(true);
  };

  const handleCreate = async (options) => {
    try {
      setCreating(true);
      setGenerationProgress(0);
      
      // Stage 1: Analyzing
      setGenerationStage("analyzing");
      setGenerationProgress(25);
      
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Stage 2: Generating
      setGenerationStage("generating");
      setGenerationProgress(50);
      
      // Call backend API
      const course = await courseAPI.generateCourse(options);
      
      // Stage 3: Complete
      setGenerationStage("complete");
      setGenerationProgress(100);
      
      await new Promise(resolve => setTimeout(resolve, 500));
      
      // Transform course data to match expected format
      const transformedCourse = {
        id: course.courseId || course._id || Date.now().toString(),
        title: course.courseTitle,
        description: `Learn ${options.topic} with ${options.modules} comprehensive modules`,
        progress: 0,
        totalLessons: course.lessons?.length || 0,
        completedLessons: 0,
        completedLessonIds: [],
        lessons: course.lessons.map((lesson, index) => ({
          id: index + 1,
          title: lesson.title,
          content: lesson.content,
          quiz: lesson.quiz || [],
        })),
      };
      
      // Add new course to the courses list
      setCourses((prevCourses) => [transformedCourse, ...prevCourses]);
      persistCompletions({ ...completedMap, [transformedCourse.id]: [] });
      
      setCreating(false);
      selectCourse(transformedCourse);
    } catch (error) {
      console.error('Error generating course:', error);
      setCreating(false);
      alert(error.message || 'Failed to generate course. Please try again.');
    }
  };

  const handleDeleteCourse = async (courseId) => {
    const target = courses.find((c) => c.id === courseId);
    const name = target?.title || "this course";
    const confirmed = window.confirm(`Delete ${name}? This cannot be undone.`);
    if (!confirmed) return;

    try {
      await courseAPI.deleteCourse(courseId);
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
      if (selectedCourse?.id === courseId) {
        handleNewCourse();
      }
    } catch (error) {
      console.error('Error deleting course:', error);
      alert(error.message || 'Failed to delete course. Please try again.');
    }
  };

  const handleNewCourse = () => { 
    setViewMode("welcome"); 
    setSelectedCourse(null); 
    setCreateQuery(""); 
    setMobileMenuOpen(false); 
  };

  function persistCompletions(nextMap) {
    setCompletedMap(nextMap);
    localStorage.setItem("courseCompletions", JSON.stringify(nextMap));
  }

  function toggleLessonComplete(courseId, lessonId) {
    const current = completedMap[courseId] || [];
    const exists = current.includes(lessonId);
    const nextIds = exists ? current.filter((id) => id !== lessonId) : [...current, lessonId];
    const nextMap = { ...completedMap, [courseId]: nextIds };
    persistCompletions(nextMap);

    setCourses((prev) =>
      prev.map((course) =>
        course.id === courseId
          ? {
              ...course,
              completedLessonIds: nextIds,
              completedLessons: nextIds.length,
            }
          : course
      )
    );

    if (selectedCourse?.id === courseId) {
      setSelectedCourse((prev) =>
        prev
          ? {
              ...prev,
              completedLessonIds: nextIds,
              completedLessons: nextIds.length,
            }
          : prev
      );
    }
  }

  const currentLesson = selectedCourse?.lessons?.[activeLesson];

  return (
    <div className="min-h-screen flex relative">
      {/* Course Creation Modal */}
      <CourseCreationModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        topic={createQuery}
        onGenerate={handleCreate}
      />

      {/* Generation Progress */}
      {creating && (
        <CourseGenerationProgress
          stage={generationStage}
          progress={generationProgress}
        />
      )}

      {/* Mobile Menu Button */}
      <button
        onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
        className="lg:hidden fixed top-4 left-4 z-50 p-2 rounded-lg bg-black/90 border border-white/10 text-white hover:bg-white/5 transition-colors"
      >
        {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 backdrop-blur-sm z-40"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <motion.aside
        className={`h-screen border-r border-white/10 bg-black flex flex-col z-40 shrink-0 transition-transform duration-300 fixed left-0 lg:sticky lg:top-0 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        initial={false}
        animate={{
          width: sidebarCollapsed ? 60 : 280
        }}
        transition={{ duration: 0.3 }}
      >
        <DashboardSidebar
          sidebarCollapsed={sidebarCollapsed}
          setSidebarCollapsed={setSidebarCollapsed}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          courses={courses}
          selectedCourse={selectedCourse}
          onSelectCourse={selectCourse}
          onNewCourse={handleNewCourse}
          onDeleteCourse={handleDeleteCourse}
        />
      </motion.aside>

      {/* Main */}
      <main className="flex-1 min-h-screen overflow-y-auto bg-black w-full">
        <AnimatePresence mode="wait">
          {viewMode === "welcome" && (
            <motion.div key="welcome" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <WelcomeScreen
                createQuery={createQuery}
                setCreateQuery={setCreateQuery}
                creating={creating}
                onGenerate={handleOpenModal}
              />
            </motion.div>
          )}

          {viewMode === "course" && selectedCourse && (
            <motion.div key="course" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-col">
              {/* Action Tabs */}
              <div className="sticky top-0 z-20 border-b border-white/10 bg-black/90 backdrop-blur-xl">
                <div className="flex overflow-x-auto px-3 sm:px-4 scrollbar-hide">
                  {actionTabs.map((tab) => (
                    <button key={tab.id} onClick={() => { setActiveTab(tab.id); if (tab.id === "objective") resetObj(); }} className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-3 sm:py-3.5 text-xs sm:text-sm font-medium whitespace-nowrap border-b-2 transition-all ${activeTab === tab.id ? "border-white text-white" : "border-transparent text-white/50 hover:text-white hover:border-white/30"}`}>
                      <tab.icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      <span className="hidden xs:inline">{tab.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 pt-6 sm:pt-10 pb-8 px-4 sm:px-6 lg:pt-20 lg:pb-12 lg:px-10 max-w-4xl mx-auto w-full">
                <AnimatePresence mode="wait">
                  {/* Content */}
                  {activeTab === "content" && (
                    <motion.div key="content" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <CourseContent
                        course={selectedCourse}
                        activeLesson={activeLesson}
                        setActiveLesson={setActiveLesson}
                        onToggleComplete={() => toggleLessonComplete(selectedCourse.id, activeLesson + 1)}
                        isLessonComplete={selectedCourse.completedLessonIds?.includes(activeLesson + 1)}
                      />
                    </motion.div>
                  )}

                  {/* Quiz */}
                  {activeTab === "quiz" && (
                    <motion.div key="quiz" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <div className="text-center py-20">
                        <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-gradient-to-br from-cyan-400/20 to-blue-500/20 border border-white/10 flex items-center justify-center">
                          <HelpCircle className="w-10 h-10 text-cyan-400" />
                        </div>
                        <h3 className="text-2xl font-bold text-white mb-3" style={{ fontFamily: "'Sora', sans-serif" }}>
                          Coming Soon
                        </h3>
                        <p className="text-white/60 max-w-md mx-auto">
                          Interactive quizzes are being prepared to help you test your knowledge on each lesson.
                        </p>
                      </div>
                    </motion.div>
                  )}

                  {/* Objective */}
                  {activeTab === "objective" && (
                    <motion.div key="objective" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <div className="text-center py-20">
                        <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-gradient-to-br from-cyan-400/20 to-blue-500/20 border border-white/10 flex items-center justify-center">
                          <Target className="w-10 h-10 text-cyan-400" />
                        </div>
                        <h3 className="text-2xl font-bold text-white mb-3" style={{ fontFamily: "'Sora', sans-serif" }}>
                          Coming Soon
                        </h3>
                        <p className="text-white/60 max-w-md mx-auto">
                          Objective questions with detailed explanations will be available soon to enhance your learning.
                        </p>
                      </div>
                    </motion.div>
                  )}

                  {/* Code */}
                  {activeTab === "code" && (
                    <motion.div key="code" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <div className="text-center py-20">
                        <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-gradient-to-br from-cyan-400/20 to-blue-500/20 border border-white/10 flex items-center justify-center">
                          <Code2 className="w-10 h-10 text-cyan-400" />
                        </div>
                        <h3 className="text-2xl font-bold text-white mb-3" style={{ fontFamily: "'Sora', sans-serif" }}>
                          Coming Soon
                        </h3>
                        <p className="text-white/60 max-w-md mx-auto">
                          Coding challenges with real-world problems will be added to help you practice.
                        </p>
                      </div>
                    </motion.div>
                  )}

                  {/* Edit */}
                  {activeTab === "edit" && (
                    <motion.div key="edit" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <EditCourse course={selectedCourse} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
};

export default Dashboard;
