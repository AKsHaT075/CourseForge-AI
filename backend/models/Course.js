import mongoose from 'mongoose';

const CourseSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  courseTitle: {
    type: String,
    required: true
  },
  topic: {
    type: String,
    required: true
  },
  lessons: [{
    title: String,
    content: String,
    keyPoints: [String],
    quiz: [{
      question: String,
      options: [String],
      answer: String
    }],
    assignment: String
  }],
  views: {
    type: Number,
    default: 0
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

export default mongoose.model('Course', CourseSchema);
